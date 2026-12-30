import { test } from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync, rmSync, writeFileSync, mkdirSync, readFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { Store } from '../build/store.js'
import { ask, sceneFor } from '../build/ai.js'
import { changeProfile, defaultsAI, validateAI, profileFor } from '../build/ai-settings.js'
import { parseModels } from '../build/models.js'

const entry = {
  slug: 'gpt-6.3-astra',
  display_name: 'GPT-6.3-Astra',
  visibility: 'list',
  supported_reasoning_levels: ['low', 'medium', 'high'].map((effort) => ({ effort })),
  additional_speed_tiers: ['fast'],
}
const entries = [
  entry,
  {
    ...entry,
    slug: 'other',
    display_name: 'Other',
    additional_speed_tiers: [],
    supported_reasoning_levels: [{ effort: 'medium' }],
  },
  { ...entry, slug: 'private', visibility: 'hide' },
]
const models = parseModels(entries)
const prefs = defaultsAI(models)
test('only visible models and compatible settings are selectable', () => {
  assert.deepEqual(
    models.map((m) => m.id),
    ['gpt-6.3-astra', 'other'],
  )
  const changed = changeProfile(prefs, models, 'translate', { model: 'other' })
  assert.deepEqual(profileFor(changed, 'translate'), { model: 'other', effort: 'medium', fast: false })
  validateAI(changed, models)
  for (const override of [
    { model: 'private' },
    { model: 'other', effort: 'medium', fast: true },
    { effort: 'unknown' },
    { fast: 'yes' },
  ])
    assert.throws(() => validateAI({ ...prefs, overrides: { chat: override } }, models))
})
test('scene overrides survive a temporary default change and can reset independently', () => {
  const first = changeProfile(prefs, models, 'base', { fast: false, effort: 'high' })
  const second = changeProfile(first, models, 'base', { fast: true, effort: 'low' })
  assert.deepEqual(second, prefs)
  const third = changeProfile(second, models, 'chat', prefs.base)
  assert.deepEqual(profileFor(third, 'chat'), prefs.base)
  assert.equal(profileFor(third, 'grammar').effort, 'high')
  assert.equal(sceneFor('zh'), 'translate')
  assert.equal(sceneFor('en'), 'translate')
})
function temporary(t) {
  const dir = mkdtempSync(join(tmpdir(), 'lingora-ai-unit-'))
  const previous = process.env.CODEX_HOME
  process.env.CODEX_HOME = dir
  writeFileSync(join(dir, 'models_cache.json'), JSON.stringify({ models: entries }))
  t.after(() => {
    if (previous === undefined) delete process.env.CODEX_HOME
    else process.env.CODEX_HOME = previous
    rmSync(dir, { recursive: true, force: true })
  })
  return dir
}
test('SQLite persists routing, ignores stale caches, and rolls back invalid saves', async (t) => {
  const dir = temporary(t)
  const calls = []
  const open = () =>
    new Store(join(dir, 'isolated.db'), 'resources/dictionary.db', async (task, text, ctx, profile) => {
      calls.push({ task, profile })
      return task + '-' + calls.length
    })
  let db = open()
  const run = (task) => db.run({ op: 'ai', task, text: 'happy' })
  const save = (cfg) => db.savePreferences('Alt+D', undefined, undefined, cfg)
  try {
    for (const task of ['en', 'zh', 'chat', 'grammar', 'explain']) {
      await run(task)
      assert.deepEqual(calls.at(-1).profile, profileFor(prefs, sceneFor(task)))
    }
    const updated = changeProfile(prefs, models, 'translate', { model: 'other' })
    save(updated)
    db.close()
    db = open()
    assert.deepEqual(db.readAI(), updated)
    assert.equal((await run('en')).cached, false)
    assert.equal(calls.at(-1).profile.model, 'other')
    assert.equal((await run('en')).cached, true)
    assert.equal((await run('zh')).cached, false)
    assert.equal((await run('grammar')).cached, true)
    save(changeProfile(updated, models, 'explain', { effort: 'high' }))
    assert.equal((await db.run({ op: 'lookup', text: 'happy' })).answer, undefined)
    assert.equal((await run('explain')).cached, false)
    save({ ...updated, cache: false })
    assert.equal((await run('en')).cached, false)
    assert.equal((await run('en')).cached, false)
    assert.equal((await db.run({ op: 'lookup', text: 'happy' })).answer, undefined)
    assert.throws(() => db.savePreferences('Alt+S', undefined, undefined, { ...updated, cache: 'yes' }))
    assert.equal(db.readShortcut(), 'Alt+D')
    assert.equal(db.readAI().cache, false)
  } finally {
    db.close()
  }
})
test('SDK passes model, effort and optional priority to the isolated CLI', async (t) => {
  const dir = temporary(t)
  const previous = process.env.HOME
  process.env.HOME = dir
  t.after(() => {
    process.env.HOME = previous
  })
  const bin = join(dir, '.local', 'bin')
  mkdirSync(bin, { recursive: true })
  writeFileSync(
    join(bin, 'codex'),
    `#!/bin/sh
printf '%s\\n' "$@" > "$HOME/options"
cat >/dev/null
echo '{"type":"item.completed","item":{"id":"i1","type":"agent_message","text":"ok"}}'
echo '{"type":"turn.completed","usage":{}}'
`,
    { mode: 0o700 },
  )
  for (const scene of ['translate', 'grammar']) {
    const config = profileFor(prefs, scene)
    assert.equal(await ask(scene === 'translate' ? 'en' : scene, 'ok', [], config), 'ok')
    const args = readFileSync(join(dir, 'options'), 'utf8').split('\n')
    assert.equal(args[args.indexOf('--model') + 1], config.model)
    assert.ok(args.includes('model_reasoning_effort="' + config.effort + '"'))
    assert.equal(args.includes('service_tier="priority"'), config.fast)
    assert.ok(args.includes('--ignore-user-config') && args.includes('--ephemeral'))
  }
})

test('selection summaries cache separately and passage discussions stay isolated from the tutor', async (t) => {
  const dir = temporary(t)
  const calls = []
  const store = new Store(
    join(dir, 'isolated.db'),
    'resources/dictionary.db',
    async (task, text, history, profile, passage) => {
      calls.push({ task, text, history, profile, passage })
      return 'reply-' + calls.length
    },
  )
  t.after(() => store.close())
  const text = 'Meaning is shaped by context.'
  const summary = { op: 'ai', task: 'summary', text }
  assert.equal((await store.run(summary)).cached, false)
  assert.equal(calls.at(-1).task, 'summary')
  assert.equal(sceneFor('summary'), 'explain')
  assert.equal((await store.run(summary)).cached, true)
  assert.equal((await store.run({ ...summary, task: 'zh' })).cached, false)
  await store.run({ op: 'ai', task: 'chat', text: 'Private tutor message' })
  const question = 'What does it mean?'
  const ask = { op: 'discuss', text, question, history: [] }
  await store.run(ask)
  assert.deepEqual(calls.at(-1), {
    task: 'discuss',
    text: question,
    history: [],
    profile: profileFor(prefs, 'chat'),
    passage: text,
  })
  const history = Array.from({ length: 8 }, (_, i) => ({ source: 'Q' + i, result: 'A' + i }))
  await store.run({ ...ask, history })
  assert.deepEqual(calls.at(-1).history, history.slice(-6))
  assert.equal(store.state().chat.length, 1)
  assert.equal(store.state().events[0].type, 'discuss')
  await assert.rejects(store.run({ ...ask, question: ' ' }))
  await assert.rejects(store.run({ ...ask, text: 'x'.repeat(5001) }))
  await assert.rejects(store.run({ ...ask, history: [null] }))
  await assert.rejects(store.run({ ...summary, task: 'discuss' }))
  assert.equal(calls.length, 5)
})
