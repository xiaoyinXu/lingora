import test from 'node:test'
import assert from 'node:assert/strict'
import { DatabaseSync } from 'node:sqlite'
import { mkdtempSync, readFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { Daily, localDay, parseLessons } from '../build/daily.js'
import { Store } from '../build/store.js'

const raw = readFileSync('tests/fixtures/daily.json', 'utf8')
const first = parseLessons(raw)
const second = JSON.stringify({
  lessons: first.map((l) => ({
    ...l,
    word: l.word + 's',
    example: l.example.replace(l.word, l.word + 's'),
    sentence: 'Now, ' + l.sentence,
  })),
})
function setup(t, generate) {
  const db = new DatabaseSync(':memory:')
  let time = new Date(2026, 11, 21, 23, 59)
  const daily = new Daily(
    db,
    () => ({ model: 'local-test' }),
    generate,
    () => time,
  )
  t.after(() => {
    daily.stop()
    db.close()
  })
  return {
    daily,
    advance: (minutes) => {
      time = new Date(+time + minutes * 60000)
    },
  }
}

test('simultaneous refreshes share one call and same-day startup uses SQLite', async (t) => {
  const dir = mkdtempSync(join(tmpdir(), 'lingora-day-'))
  let calls = 0
  const open = () =>
    new Store(
      join(dir, 'test.db'),
      'resources/dictionary.db',
      undefined,
      async (day, previous, profile) => {
        calls++
        assert.equal(day, localDay())
        assert.equal(previous.length, 0)
        assert.ok(profile.model)
        return raw
      },
    )
  let store = open()
  t.after(() => {
    store.close()
    rmSync(dir, { recursive: true })
  })
  await Promise.all([store.daily.refresh(), store.daily.refresh(), store.daily.refresh(true)])
  assert.deepEqual(store.state().daily.edition.lessons, first)
  store.close()
  store = open()
  await store.daily.refresh()
  assert.deepEqual(store.state().daily.edition.lessons, first)
  assert.equal(calls, 1)
  assert.equal(store.state().events.length, 0)
})
test('local calendar rollover keeps the last success during failures and allows manual retry', async (t) => {
  let calls = 0
  const { daily, advance } = setup(t, async (day, previous) => {
    calls++
    if (calls === 1) return raw
    assert.equal(day, '2026-12-22')
    assert.deepEqual(previous, first)
    if (calls === 2) throw Error('offline')
    return second
  })
  await daily.refresh()
  advance(1)
  await daily.refresh()
  assert.equal(daily.state.day, '2026-12-22')
  assert.equal(daily.state.edition.day, '2026-12-21')
  assert.ok(daily.state.error)
  await daily.refresh()
  assert.equal(calls, 2)
  await daily.refresh(true)
  assert.equal(daily.state.edition.day, daily.state.day)
  assert.equal(daily.state.error, undefined)
  assert.equal(calls, 3)
})
test('corrupted, repeated or incomplete responses are not cached and retry is bounded', async (t) => {
  for (const bad of [
    '{}',
    'not JSON',
    JSON.stringify({ lessons: [first[0], first[0], first[2]] }),
    raw.replace(first[0].meaning, 'wrong'),
  ])
    assert.throws(() => parseLessons(bad))
  assert.throws(() => parseLessons(raw, first))
  let calls = 0
  const { daily, advance } = setup(t, async () => {
    calls++
    return '{}'
  })
  advance(2)
  for (const minutes of [0, 15, 60, 240, 300]) {
    advance(minutes)
    await daily.refresh()
  }
  assert.equal(calls, 4)
  assert.ok(daily.state.error)
  assert.equal(daily.state.edition, undefined)
})
test('midnight during generation discards the stale reply and starts the right day', async (t) => {
  const { daily, advance } = setup(t, async (day) => {
    if (day === '2026-12-21') {
      advance(1)
      return raw
    }
    return second
  })
  await daily.refresh()
  assert.equal(daily.state.edition.day, '2026-12-22')
  assert.deepEqual(daily.state.edition.lessons, parseLessons(second))
})
test('quitting cancels a pending lesson without publishing it', async (t) => {
  const { daily } = setup(t, async (day, previous, profile, signal) => {
    await new Promise((resolve) => signal.addEventListener('abort', resolve, { once: true }))
    return raw
  })
  const request = daily.refresh()
  await Promise.resolve()
  daily.stop()
  await request
  assert.equal(daily.state.edition, undefined)
})

const single = JSON.stringify({ lessons: [first[0]] })
test('draws use fresh requests beyond the old pool, persist, and bookmark the actual visible pair', async (t) => {
  const dir = mkdtempSync(join(tmpdir(), 'lingora-draw-'))
  let calls = 0
  const open = () =>
    new Store(
      join(dir, 'test.db'),
      'resources/dictionary.db',
      undefined,
      async (day, previous, profile, signal, part) => {
        calls++
        if (!part) return single
        if (part === 'sentence') return JSON.stringify(first[1])
        const word = 'test' + String.fromCharCode(97 + Math.floor(calls / 26), 97 + (calls % 26))
        return JSON.stringify({ ...first[2], word, example: 'Example with ' + word })
      },
    )
  let store = open()
  t.after(() => {
    store.close()
    rmSync(dir, { recursive: true })
  })
  await store.daily.refresh()
  const current = () => store.daily.state.edition.lessons[0]
  for (let i = 0; i < 42; i++) {
    const old = current()
    await store.daily.change('word')
    assert.notEqual(current().word, old.word)
    assert.equal(current().sentence, old.sentence)
  }
  const before = current()
  await store.daily.change('sentence')
  assert.equal(current().word, before.word)
  assert.equal(current().sentence, first[1].sentence)
  const item = current()
  await store.bookmarkDaily('word', first[0].word, true)
  assert.equal(store.state().saved.length, 0)
  for (const part of ['word', 'sentence']) {
    await store.bookmarkDaily(part, item[part], true)
    await store.bookmarkDaily(part, item[part], true)
  }
  store.close()
  store = open()
  await store.daily.refresh()
  assert.deepEqual(current(), item)
  assert.equal(store.state().saved.length, 2)
  assert.equal(store.state().saved.find((x) => x.kind === 'word').back, item.pos + ' ' + item.meaning)
  assert.equal(store.state().saved.find((x) => x.kind === 'sentence').back, item.translation)
  await store.bookmarkDaily('word', item.word, false)
  assert.equal(store.saved(item.word), false)
  assert.ok(store.saved(item.sentence))
  await store.daily.change('today')
  assert.deepEqual(current(), first[0])
  assert.equal(calls, 44)
  assert.ok(store.saved(item.sentence))
})

test('simultaneous draws preserve both results, same-row clicks coalesce and failures keep the pair', async (t) => {
  const pending = {}
  let calls = 0
  const { daily } = setup(t, async (day, previous, profile, signal, part) => {
    if (!part) return single
    calls++
    return new Promise((resolve) => {
      pending[part] = resolve
    })
  })
  await daily.refresh()
  const word = daily.change('word')
  const sentence = daily.change('sentence')
  await daily.change('sentence')
  assert.equal(calls, 2)
  pending.sentence(JSON.stringify(first[2]))
  await sentence
  assert.equal(daily.state.edition.lessons[0].word, first[0].word)
  pending.word(JSON.stringify(first[1]))
  await word
  const pair = daily.state.edition.lessons[0]
  assert.equal(pair.word, first[1].word)
  assert.equal(pair.sentence, first[2].sentence)
  for (const raw of ['{}', JSON.stringify(first[1]), 'bad']) {
    const retry = daily.change('word')
    pending.word(raw)
    await retry
    assert.equal(daily.state.draws.word, 'error')
    assert.deepEqual(daily.state.edition.lessons[0], pair)
  }
})

test('late draws cannot overwrite the next day', async (t) => {
  let resolve
  const { daily, advance } = setup(t, async (day, previous, profile, signal, part) => {
    if (part)
      return new Promise((r) => {
        resolve = r
      })
    return previous.length ? second : single
  })
  await daily.refresh()
  const old = daily.change('word')
  advance(1)
  await daily.refresh()
  resolve(JSON.stringify(first[2]))
  await old
  assert.deepEqual(daily.state.edition.lessons, parseLessons(second))
  assert.equal(daily.state.browsing, false)
})

test('WidgetKit can only add issued material, including a stale displayed snapshot', async (t) => {
  const store = new Store(':memory:', 'resources/dictionary.db')
  t.after(() => store.close())
  const token = store.widgetToken(first[0])
  assert.equal(store.widgetToken(first[0]), token)
  store.widgetToken(first[1])
  const link = 'lingora://bookmark/' + token + '/'
  for (const bad of [
    'lingora://bookmark/' + '0'.repeat(36) + '/word',
    link + 'other',
    link + 'word?text=bad',
    link + 'remove',
  ]) {
    assert.equal(await store.saveWidgetLink(bad), false)
  }
  assert.equal(store.state().saved.length, 0)
  for (const part of ['word', 'sentence', 'word']) {
    assert.equal(await store.saveWidgetLink(link + part), true)
    assert.ok(store.saved(first[0][part]))
  }
  assert.equal(store.state().saved.length, 2)
  assert.equal(store.state().events.length, 2)
})
