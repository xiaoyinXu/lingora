import test from 'node:test'
import assert from 'node:assert/strict'
import { daily } from '../src/daily.ts'
test('daily material is stable within each local date and rotates at midnight', () => {
  const start = new Date(2026, 11, 20)
  assert.deepEqual(daily(start), daily(new Date(2026, 11, 20, 23, 59)))
  for (let i = 0; i < 365; i++) {
    const a = daily(new Date(2026, 11, 20 + i)),
      b = daily(new Date(2026, 11, 21 + i))
    assert.notEqual(a.word, b.word)
    assert.notEqual(a.sentence, b.sentence)
  }
})
