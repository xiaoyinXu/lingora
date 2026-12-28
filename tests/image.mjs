import test from 'node:test'
import assert from 'node:assert/strict'
import { readImage } from '../build/image.js'
import { Store } from '../build/store.js'

test('reject invalid or oversized image inputs without accepting file paths', async () => {
  for (const bad of ['', '/etc/hosts', null, new Uint8Array(), Buffer.from('not an image')])
    await assert.rejects(readImage(bad), /无法读取图片/)
  await assert.rejects(readImage(new Uint8Array(16 * 1024 * 1024 + 1)), /16 MB/)
})

test('image-only chat translates both directions, questions use text and isolated history', async (t) => {
  const calls = []
  const db = new Store(
    ':memory:',
    'resources/dictionary.db',
    async (task, input, history, _, passage) => {
      calls.push({ task, input, history, passage })
      return 'answer'
    },
  )
  t.after(() => db.close())
  const image = { op: 'imageChat', text: 'Leave the door open.', question: '' }
  await db.run(image)
  assert.equal(calls[0].task, 'zh')
  await db.run({ ...image, text: '请把门开着。' })
  assert.equal(calls[1].task, 'en')
  await db.run({ ...image, question: 'What does this mean?' })
  assert.equal(calls[2].task, 'discuss')
  assert.equal(calls[2].passage, image.text)
  assert.equal(calls[2].history.length, 2)
  const selection = { text: 'A book passage', history: [{ source: 'Why?', result: 'Because.' }] }
  await db.run({ ...image, question: 'Explain this', selection })
  assert.deepEqual(calls[3], {
    task: 'discuss',
    input: 'Explain this',
    history: selection.history,
    passage: selection.text + '\n\n' + image.text,
  })
  assert.equal(db.state().chat.length, 3)
  assert.equal(db.state().events[0].type, 'discuss')
  await assert.rejects(db.run({ ...image, text: 'a'.repeat(5001) }))
  await assert.rejects(db.run({ ...image, question: 'a'.repeat(1001), selection }))
  assert.equal(calls.length, 4)
})

import { smartEngine } from '../build/image-settings.js'
import { mkdtempSync, rmSync } from 'node:fs'
import { join } from 'node:path'
import { tmpdir } from 'node:os'

test('Smart keeps clear text local and uses visual context for uncertain layouts', () => {
  const line = { x: 0.05, y: 0.4, w: 0.42, h: 0.15, confidence: 0.98 }
  assert.equal(smartEngine([line]), 'apple')
  assert.equal(smartEngine([{ ...line, confidence: 0.5 }]), 'apple')
  assert.equal(smartEngine([line, { ...line, y: 0.2 }]), 'apple')
  for (const sample of [
    [],
    [{ ...line, confidence: 0.3 }],
    [{ ...line, w: 0.1 }],
    [line, { ...line, x: 0.55 }],
  ])
    assert.equal(smartEngine(sample), 'gpt')
})

test('image settings persist separately from upload permission and reject invalid changes', async (t) => {
  const dir = mkdtempSync(join(tmpdir(), 'lingora-image-'))
  const open = () => new Store(join(dir, 'test.db'), 'resources/dictionary.db')
  let store = open()
  t.after(() => {
    store.close()
    rmSync(dir, { recursive: true, force: true })
  })
  assert.deepEqual(store.readImages(), { translation: 'smart', quickChat: 'gpt' })
  const save = (value) =>
    store.savePreferences(undefined, undefined, undefined, undefined, 'zh-CN', undefined, value)
  assert.throws(() => save({ translation: 'apple', quickChat: 'invalid' }), /图片翻译设置无效/)
  assert.equal(store.readLanguage(), 'en')
  const next = { translation: 'gpt', quickChat: 'apple' }
  save(next)
  assert.equal(store.imageConsent(), false)
  const action = { op: 'vision', scope: 'translate', jpeg: new Uint8Array() }
  await assert.rejects(store.run(action), /已取消发送图片/)
  store.allowImages()
  store.close()
  store = open()
  assert.deepEqual(store.readImages(), next)
  assert.equal(store.imageConsent(), true)
  await assert.rejects(store.run(action), /无法读取图片/)
  assert.equal(store.state().events.length, 0)
})
