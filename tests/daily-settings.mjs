import test from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync, readFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { dailyDefaults, dailyGuidance, validateDaily, promptLimit } from '../build/daily-settings.js'
import { Store } from '../build/store.js'

const custom = {
  level: 'C1–C2',
  style: 'Poetic',
  topics: ['Nature', 'Art'],
  prompt: '请用海洋意象。\nUse "tide".',
}

test('default and custom instructions cover difficulty, style, topics and multiline prompts', () => {
  const defaults = dailyDefaults()
  assert.equal(defaults.level, 'B1–B2')
  assert.equal(defaults.style, 'Reflective')
  assert.ok(defaults.topics.includes('Philosophy'))
  assert.match(dailyGuidance(defaults), /self-discovery/)
  const prompt = dailyGuidance(validateDaily(custom))
  for (const phrase of [custom.level, 'poetic', 'Nature, Art', JSON.stringify(custom.prompt)])
    assert.ok(prompt.includes(phrase))
  assert.doesNotMatch(prompt, /self-discovery|Philosophy|reflective/)
  const any = dailyGuidance(validateDaily({ ...custom, topics: [], prompt: '   ' }))
  assert.match(any, /Explore any topic/)
  assert.doesNotMatch(any, /learner instructions/)
})

test('invalid daily preferences cannot partially save another setting', (t) => {
  const store = new Store(':memory:', 'resources/dictionary.db')
  t.after(() => store.close())
  assert.doesNotThrow(() => validateDaily({ ...custom, prompt: 'a'.repeat(promptLimit) }))
  for (const patch of [
    { prompt: 'a'.repeat(promptLimit + 1) },
    { prompt: 42 },
    { level: 'all' },
    { topics: 'Art' },
    { topics: ['bad'] },
    { style: 'bad' },
  ]) {
    assert.throws(
      () =>
        store.savePreferences(undefined, undefined, undefined, undefined, 'zh-CN', {
          ...custom,
          ...patch,
        }),
      /每日英语/,
    )
    assert.equal(store.readLanguage(), 'en')
    assert.deepEqual(store.readDaily(), dailyDefaults())
  }
})

test('SQLite persists daily preferences and the next word and sentence use edits without replacing the cached day', async (t) => {
  const dir = mkdtempSync(join(tmpdir(), 'lingora-prefs-'))
  const { lessons } = JSON.parse(readFileSync('tests/fixtures/daily.json', 'utf8'))
  const calls = []
  const open = () =>
    new Store(
      join(dir, 'prefs.db'),
      'resources/dictionary.db',
      undefined,
      async (day, history, profile, signal, part, prefs) => {
        calls.push({ part, prefs })
        return JSON.stringify(part ? lessons[1] : { lessons: [lessons[0]] })
      },
    )
  let store = open()
  t.after(() => {
    store.close()
    rmSync(dir, { recursive: true })
  })
  store.savePreferences(undefined, undefined, undefined, undefined, undefined, custom)
  store.close()
  store = open()
  assert.deepEqual(store.readDaily(), custom)
  await store.daily.refresh()
  const edited = { ...custom, prompt: 'A different perspective' }
  store.savePreferences(undefined, undefined, undefined, undefined, undefined, edited)
  await store.daily.refresh()
  assert.equal(store.daily.state.edition.lessons[0].word, lessons[0].word)
  assert.equal(calls.length, 1)
  await store.daily.change('word')
  await store.daily.change('sentence')
  assert.deepEqual(calls, [
    { part: undefined, prefs: custom },
    { part: 'word', prefs: edited },
    { part: 'sentence', prefs: edited },
  ])
  assert.equal(store.daily.state.edition.lessons[0].sentence, lessons[1].sentence)
  assert.ok(!JSON.stringify(store.state()).includes(edited.prompt))
})
