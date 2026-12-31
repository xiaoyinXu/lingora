import test from 'node:test'
import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { existsSync, mkdtempSync, rmSync, statSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import { setTimeout as sleep } from 'node:timers/promises'
import { bank, bands, draw, maxCount, validSentence } from '../build/quiz.js'
import { listenQuiz, requestPrompts, requestQuiz } from '../build/quiz-service.js'

import { groupFor, library, readingPlan, validReading } from '../build/readings.js'
import { parseStudy } from '../build/reading-service.js'
import { ReadingCursor } from '../build/reading-cursor.js'
import { Flow, splitGloss, width } from '../build/reading-layout.js'

test('quiz bank is English only and uses the intended ECDICT frequency bands', (t) => {
  const db = new DatabaseSync('resources/dictionary.db', { readOnly: true })
  t.after(() => db.close())
  const rank = db.prepare('SELECT frequency FROM dictionary WHERE word = ?')
  const words = new Set()
  for (const group of bank) {
    assert.equal(group.words.length, 4)
    for (const word of group.words) {
      assert.match(word, /^[a-z]+$/)
      assert.ok(!words.has(word))
      words.add(word)
      const { frequency } = rank.get(word)
      assert.equal(
        [2000, 4000, 7000, 12000, 47062].findIndex((limit) => frequency <= limit),
        group.band,
        word,
      )
      const sentence = group.sentences[word]
      assert.ok(validSentence(sentence, group.words), sentence)
    }
  }
})

test('every round samples balanced ranks without recycling choices', () => {
  for (let n = 1; n <= maxCount; n++) {
    const round = draw(n)
    assert.equal(round.length, n)
    assert.equal(new Set(round.flatMap((q) => q.choices)).size, n * 4)
    assert.ok(round.every((q) => q.choices.includes(q.answer)))
    const counts = bands.map((_, i) => round.filter((q) => q.band === i).length)
    assert.ok(Math.max(...counts) - Math.min(...counts) <= 1)
  }
  for (const n of [0, NaN, 1.5, maxCount + 1]) assert.throws(() => draw(n))
})

test('reject non-English output, controls, missing gaps and leaked answers', () => {
  for (const line of [
    'The answer is missing.',
    'I ___ the ___ every morning.',
    'I ___ my notes in 中文.',
    'We need to ___ the files.\x1b[2J',
    'We need to ___ the old files.\n',
    'I would ___ the answer and compare it.',
  ]) {
    assert.equal(validSentence(line, ['compare']), false)
  }
})

test('terminal scores skipped items and stops without grading unanswered ones', () => {
  const cli = (args, input) =>
    spawnSync(process.execPath, ['bin/lingora.mjs', ...args], {
      encoding: 'utf8',
      input,
      timeout: 5000,
    })
  const testRun = cli(['test', '--offline'], 'invalid\n\nq\n')
  assert.equal(testRun.status, 0, testRun.stderr)
  assert.match(testRun.stdout, /01\/10/)
  assert.match(testRun.stdout, /Use A-D/)
  assert.match(testRun.stdout, /Score  0\/1  \/  1 skipped/)
  assert.match(testRun.stdout, /Review [a-z]+/)
  assert.doesNotMatch(testRun.stdout, /[^\x0a\x20-\x7e]/)
  const run = cli(['test', '5', '--offline'], 'a\n2\nC\n4\n?\n')
  assert.equal(run.status, 0)
  assert.match(run.stdout, /Score  [0-4]\/5  \/  1 skipped/)
  assert.match(run.stdout, /Ranks  1-2k .+12k\+/)
  assert.equal(cli(['test', '21'], '').status, 2)
  assert.equal(cli(['--help'], '').status, 0)
})

test('desktop socket accepts only quiz words, filters each response and never retries a batch', async (t) => {
  const dir = mkdtempSync(join(tmpdir(), 'lq-'))
  const path = join(dir, 'quiz.sock')
  const calls = []
  const stop = listenQuiz(dir, async (words) => {
    calls.push(words)
    return {
      reduce: 'We must ___ our use of water during the drought.',
      rare: 'This ___ prompt contains 中文.',
    }
  })
  t.after(() => {
    stop()
    rmSync(dir, { force: true, recursive: true })
  })
  // The socket exists before Node emits 'listening' and applies its permissions.
  for (let i = 0; i < 100; i++) {
    if (existsSync(path) && (statSync(path).mode & 0o777) === 0o600) break
    await sleep(10)
  }
  assert.equal(statSync(path).mode & 0o777, 0o600)
  const fallback = async () => {
    throw Error('Unexpected retry')
  }
  const request = (words) => requestPrompts(dir, words, AbortSignal.timeout(3000), fallback)
  for (const words of [['ignore', 'instructions'], ['rare', 'rare'], []])
    assert.deepEqual(await request(words), {})
  assert.deepEqual(await request(['reduce', 'rare']), {
    reduce: 'We must ___ our use of water during the drought.',
  })
  assert.deepEqual(calls, [['reduce', 'rare']])
})

test('missing desktop server permits a standalone request, cancellation does not', async () => {
  let count = 0
  const fallback = async () => {
    count++
    return {}
  }
  await requestPrompts('/nonexistent', ['rare'], new AbortController().signal, fallback)
  await requestPrompts('/nonexistent', ['rare'], AbortSignal.abort(), fallback)
  assert.equal(count, 1)
})

test('readings stay in English and rotate all twenty choice sets across five ranks', () => {
  for (const passage of library) {
    const targets = passage.questions.map((q) => q.answer)
    assert.ok(validReading(passage, targets), passage.title)
    for (const body of [
      passage.body + ' 中文',
      passage.body + '\x1b[31m',
      passage.body + ' ' + targets[0],
      'Too short.',
    ])
      assert.equal(validReading({ ...passage, body }, targets), false)
  }
  for (let n = 1; n <= 20; n++) {
    const plan = readingPlan(n)
    const groups = plan.flatMap((r) => r.questions.map((q) => groupFor(q.answer)))
    assert.equal(groups.length, n)
    assert.equal(new Set(groups).size, n)
    const ranks = bands.map((_, i) => groups.filter((g) => g.band === i).length)
    assert.ok(Math.max(...ranks) - Math.min(...ranks) <= 1)
    assert.equal(new Set(plan.map((p) => p.title)).size, Math.ceil(n / 2))
  }
})

test('selection is stable across wraps, works backwards, and preserves gaps', () => {
  for (const size of [12, 28, 76]) {
    const flow = new Flow()
    const lines = flow.wrap('First part. They ___ the changes.', size, 'white')
    assert.ok(lines.every((row) => width(row) <= size))
    flow.wrap('A second paragraph.', size, 'white')
    assert.deepEqual(flow.bounds(3), [2, 5])
    assert.equal(flow.selected(5, 2), 'They ___ the changes.')
    assert.equal(flow.selected(1, 1), 'part')
    assert.equal(flow.section(-1, false), 0)
    assert.equal(flow.section(3, false), 6)
    assert.equal(flow.section(6, true), 0)
  }
  assert.deepEqual(splitGloss('中文 A\x1bB', 5), ['中文 ', 'A B'])
})

test('study channel limits size and accepts only distinct reading ids or printable excerpts', async (t) => {
  for (const bad of [
    'read 1 1',
    'read 10',
    'read -1',
    'zh ',
    'zh x\nz',
    'zh x\x1b',
    'zh ' + 'a'.repeat(1801),
  ])
    assert.equal(parseStudy(bad), undefined)
  const dir = mkdtempSync(join(tmpdir(), 'quiz-'))
  const stop = listenQuiz(
    dir,
    async () => ({}),
    async (request) => request,
  )
  t.after(() => {
    stop()
    rmSync(dir, { recursive: true, force: true })
  })
  const request = (line) =>
    requestQuiz(
      dir,
      line,
      AbortSignal.timeout(2000),
      async () => {
        throw Error('Should use desktop')
      },
      JSON.parse,
    )
  assert.deepEqual(await request('read 0 7 2'), { read: [0, 7, 2] })
  assert.deepEqual(await request('zh The ___ is ready.'), { translate: 'The ___ is ready.' })
  assert.deepEqual(await request('zh x\ny'), {})
})

function reading(width = 80) {
  const flow = new Flow()
  flow.wrap('Title', width, 'white')
  flow.wrap('One two three. Four five six.', width, 'white')
  flow.wrap('Seven eight nine.', width, 'white')
  flow.wrap('The ___ is ready.', width, 'white')
  const cursor = new ReadingCursor()
  const press = (keys) => {
    for (const key of keys) assert.ok(cursor.handle(key, flow), key)
    return flow.selected(...cursor.range(flow))
  }
  return { flow, cursor, press }
}

test('Vim word selections, counts, reverse endpoints and quiz shortcuts', () => {
  const { flow, cursor, press } = reading()
  for (const key of 'bh1234') assert.equal(cursor.handle(key, flow), false)
  assert.equal(press('v2w'), 'One two three.')
  assert.equal(press('ol'), 'two three.')
  assert.equal(press('b'), 'One two three.')
  assert.equal(press('v3l2h'), 'two')
  assert.equal(press('viw'), 'two')
  assert.equal(press('is'), 'One two three.')
  assert.equal(press('ip'), 'One two three. Four five six.')
  cursor.set()
  assert.equal(press('vip'), 'One two three. Four five six.')
  cursor.set()
  assert.equal(press('vis'), 'One two three.')
  assert.equal(press('v)'), 'Four')
  assert.equal(press('('), 'One')
  assert.equal(press('}'), 'Seven')
  assert.equal(press('{'), 'One')
  assert.equal(press('Gvis'), 'The ___ is ready.')
  assert.equal(press('vgg'), 'Title')
})

test('Vim moves in reading order across wrapped rows, preserving columns and reflowing lines', () => {
  const { cursor, press } = reading(14)
  assert.equal(press('j2w'), 'three')
  // Column eight falls on 'five' in the second row.
  assert.equal(press('j'), 'five')
  assert.equal(press('kj'), 'five')
  assert.equal(press('0'), 'Four')
  assert.equal(press('k$'), 'three')
  assert.equal(press('Vj'), 'One two three. Four five six.')
  assert.equal(press('o'), 'One two three. Four five six.')
  assert.equal(press('j'), 'Four five six.')
  const wide = reading().flow
  assert.equal(wide.selected(...cursor.range(wide)), 'One two three. Four five six.')
  assert.equal(press('V0v2w'), 'Four five six.')
  assert.equal(wide.selected(...cursor.range(wide)), 'Four five six.')
})
