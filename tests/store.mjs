import test from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { Store } from '../build/store.js'

function setup(
  t,
  provider = async () => {
    throw Error('unexpected network call')
  },
) {
  const dir = mkdtempSync(join(tmpdir(), 'lingora-unit-'))
  const open = () => new Store(join(dir, 'learning.db'), 'resources/dictionary.db', provider)
  const obj = {
    store: open(),
    restart() {
      this.store.close()
      this.store = open()
    },
  }
  t.after(() => {
    obj.store.close()
    rmSync(dir, { recursive: true })
  })
  return obj
}
test('offline lookup, prefix escaping and history after reopen', async (t) => {
  const db = setup(t)
  for (const text of ['Robust', 'resilient', 'sophisticated', 'serendipity', 'figure out']) {
    const { entry } = await db.store.run({ op: 'lookup', text })
    assert.ok(entry?.translation, text)
  }
  assert.equal((await db.store.run({ op: 'lookup', text: 'nonsenselingoraaa' })).entry, undefined)
  assert.ok((await db.store.run({ op: 'suggest', text: 'resil' })).suggestions.includes('resilient'))
  assert.ok(
    (await db.store.run({ op: 'suggest', text: '%' })).suggestions.every((x) => x.startsWith('%')),
  )
  db.restart()
  assert.equal(db.store.state().events.length, 5)
})
test('offline spelling suggestions rank likely words without saving guesses', async (t) => {
  const { store } = setup(t)
  for (const [text, expected] of [
    ['recieve', 'receive'],
    ['resilent', 'resilient'],
    ['resilliEnt', 'resilient'],
    ['definately', 'definitely'],
    ['enviroment', 'environment'],
    ['langauge', 'language'],
    ['acomodate', 'accommodate'],
    ['speling', 'spelling'],
    ['sophosticated', 'sophisticated'],
  ]) {
    const result = await store.run({ op: 'lookup', text })
    const typing = await store.run({ op: 'suggest', text })
    assert.equal(result.corrections[0]?.word, expected, text)
    assert.ok(result.corrections[0].meaning)
    assert.equal(typing.corrections[0]?.word, expected, text)
    assert.ok(result.corrections.length <= 3)
  }
  assert.equal(store.state().events.length, 0)
  await store.run({ op: 'lookup', text: 'receive' })
  assert.deepEqual(
    store.state().events.map((e) => e.source),
    ['receive'],
  )
})
test('corrections preserve exact entries and skip sentences, short and unrelated text', async (t) => {
  const { store } = setup(t)
  const rare = await store.run({ op: 'lookup', text: 'teh' })
  assert.equal(rare.entry.word, 'teh')
  assert.equal(rare.corrections[0].word, 'the')
  for (const text of [
    'receive',
    'resilient',
    'a',
    'to',
    '中文',
    'figure out',
    'hello world!',
    'a'.repeat(80),
    'qzxxqzz',
  ]) {
    assert.deepEqual((await store.run({ op: 'lookup', text })).corrections, [], text)
  }
})
test('save, deduplicate, FSRS, reject duplicate grade, reopen and remove', async (t) => {
  const db = setup(t)
  for (const [front, kind] of [
    ['hello', 'word'],
    ['Hello', 'word'],
    ['Go ahead.', 'sentence'],
  ]) {
    await db.store.run({ op: 'save', item: { front, kind, back: '测试' } })
  }
  const { saved } = db.store.state()
  assert.equal(saved.length, 2)
  const id = saved[0].id
  await db.store.run({ op: 'grade', id, grade: 4 })
  await assert.rejects(db.store.run({ op: 'grade', id, grade: 2 }))
  db.restart()
  assert.equal(db.store.state().done, 1)
  assert.ok(db.store.state().saved[0].due > Date.now())
  await db.store.run({ op: 'remove', id })
  assert.equal(db.store.state().saved.length, 1)
})
test('separate AI cache by task, keep chat context only in current conversation', async (t) => {
  const calls = []
  const db = setup(t, async (task, input, history) => {
    calls.push({ task, input, history })
    return task + ' ' + input
  })
  const run = (task) => db.store.run({ op: 'ai', task, text: 'a' })
  for (const task of ['en', 'zh', 'explain', 'chat']) await run(task)
  db.restart()
  for (const task of ['en', 'zh', 'explain']) assert.equal((await run(task)).cached, true)
  assert.equal(calls.length, 4)
  await run('chat')
  assert.equal(calls.at(-1).history.length, 1)
  await db.store.run({ op: 'resetChat' })
  await run('chat')
  assert.deepEqual(calls.at(-1).history, [])
  assert.equal(db.store.state().events.filter((e) => e.type === 'chat').length, 3)
})
test('failed AI calls do not enter cache or history', async (t) => {
  const db = setup(t)
  await assert.rejects(db.store.run({ op: 'ai', task: 'en', text: 'example' }))
  assert.equal(db.store.state().events.length, 0)
  await assert.rejects(db.store.run({ op: 'ai', task: 'bad', text: 'example' }))
})
test('all FSRS grades reschedule and log one review per card', async (t) => {
  const { store } = setup(t)
  const intervals = []
  for (const grade of [1, 2, 3, 4]) {
    await store.run({ op: 'save', item: { front: 'word' + grade, back: 'meaning', kind: 'word' } })
    const { id } = store.state().saved[0]
    await store.run({ op: 'grade', id, grade })
    intervals.push(store.state().saved[0].due - Date.now())
  }
  assert.equal(store.state().done, 4)
  assert.ok(intervals.every((n) => n > 0))
  assert.ok(intervals[3] > intervals[0])
})
test('AI fallback for a dictionary miss is reusable offline', async (t) => {
  const db = setup(t, async () => 'A useful expression')
  const text = 'lingora example token'
  assert.equal((await db.store.run({ op: 'lookup', text })).answer, undefined)
  await db.store.run({ op: 'ai', task: 'explain', text })
  db.restart()
  assert.equal((await db.store.run({ op: 'lookup', text })).answer, 'A useful expression')
})

test('Quick Chat keeps its own six-turn context and does not change AI Tutor', async (t) => {
  const calls = []
  const { store } = setup(t, async (task, input, history) => {
    calls.push({ task, input, history })
    return 'Test answer'
  })
  await store.run({ op: 'ai', task: 'chat', text: 'Separate tutor session' })
  const message = { op: 'quickChat', question: 'How was your day?', history: [] }
  await store.run(message)
  assert.deepEqual(calls.at(-1), { task: 'chat', input: message.question, history: [] })
  const history = Array.from({ length: 9 }, (_, i) => ({ source: 'Q' + i, result: 'A' + i }))
  await store.run({ ...message, history })
  assert.deepEqual(calls.at(-1).history, history.slice(-6))
  assert.equal(store.state().chat.length, 1)
  assert.equal(store.state().events[0].type, 'quickChat')
  await assert.rejects(store.run({ ...message, question: '   ' }))
  await assert.rejects(store.run({ ...message, question: 'a'.repeat(1001) }))
  await assert.rejects(store.run({ ...message, history: [null] }))
  assert.equal(calls.length, 3)
})
