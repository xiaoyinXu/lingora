import { test } from 'node:test'
import assert from 'node:assert/strict'
import { quickTarget } from '../build/quick.js'
test('quick search distinguishes dictionary candidates and translation directions', () => {
  assert.equal(quickTarget('  '), 'empty')
  assert.equal(quickTarget('integrity'), 'word')
  assert.equal(quickTarget('figure out'), 'phrase')
  assert.equal(quickTarget('figure out', true), 'zh')
  assert.equal(quickTarget('integrity', true), 'zh')
  assert.equal(quickTarget('What part of this mess is mine to put right?'), 'zh')
  assert.equal(quickTarget('today\ntomorrow'), 'zh')
  assert.equal(quickTarget('如何理解 integrity？'), 'en')
  assert.equal(quickTarget('a'.repeat(161)), 'zh')
})
