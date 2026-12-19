import test from 'node:test'
import assert from 'node:assert/strict'
import {
  classify,
  excluded,
  selectionDefaults,
  validateSelection,
  panelBounds,
} from '../build/selection.js'
import { Store } from '../build/store.js'
import { tmpdir } from 'node:os'
import { mkdtempSync, rmSync } from 'node:fs'
import { join } from 'node:path'

test('classifies words, phrases, sentences and Chinese without truncating long text', () => {
  for (const [text, word] of [
    ['“robust.”', 'robust'],
    ['don’t', "don't"],
    ['well-being', 'well-being'],
  ])
    assert.deepEqual(classify(text), { kind: 'word', text: word })
  assert.equal(classify('figure out').kind, 'en')
  assert.equal(classify('We should be resilient.').kind, 'en')
  assert.equal(classify('请看这个 API').kind, 'zh')
  for (const s of ['', ' -- ', '1234', '🎁', 'x'.repeat(5001)]) assert.equal(classify(s), undefined)
})
test('assistant excludes apps by name and bundle, including protected apps', () => {
  const prefs = { ...selectionDefaults, excluded: '微信，com.google.Chrome, Safari.app' }
  assert.ok(excluded({ name: 'safari', bundle: 'com.apple.Safari' }, prefs))
  assert.ok(excluded({ name: '微信', bundle: 'example' }, prefs))
  assert.ok(excluded({ name: 'Chrome', bundle: 'com.google.chrome.beta' }, prefs))
  assert.ok(excluded({ name: 'Unknown', bundle: 'com.apple.Passwords' }, prefs))
  assert.ok(
    !excluded({ name: 'Safari Technology Preview', bundle: 'com.apple.SafariTechPreview' }, prefs),
  )
})
test('popup stays in the active display work area and flips above the mouse', () => {
  for (const area of [
    { x: 0, y: 32, width: 1024, height: 700 },
    { x: -1600, y: -100, width: 1600, height: 850 },
  ]) {
    for (const p of [
      { x: area.x, y: area.y },
      { x: area.x + area.width, y: area.y + area.height - 1 },
    ]) {
      const box = panelBounds(p, area, 233)
      assert.ok(box.x >= area.x && box.x + box.width <= area.x + area.width)
      assert.ok(box.y >= area.y && box.y + box.height <= area.y + area.height)
      assert.ok(box.y > p.y || box.y + box.height < p.y)
    }
  }
})
test('passive lookup does not log data. Preferences persist and invalid settings roll back', (t) => {
  const dir = mkdtempSync(join(tmpdir(), 'lingora-overlay-'))
  t.after(() => rmSync(dir, { recursive: true, force: true }))
  const open = () => new Store(join(dir, 'test.db'), 'resources/dictionary.db')
  let db = open()
  assert.ok(db.peek('resilient').translation)
  assert.deepEqual(db.state().events, [])
  const prefs = { ...selectionDefaults, mode: 'service', readAloud: true, delay: 800 }
  db.savePreferences('Alt+F', undefined, prefs)
  assert.throws(() => db.savePreferences('Alt+X', undefined, { ...prefs, delay: -1 }))
  assert.throws(() => validateSelection({ ...prefs, mode: 'unknown' }))
  db.close()
  db = open()
  assert.equal(db.readShortcut(), 'Alt+F')
  assert.deepEqual(db.readSelection(), prefs)
  db.close()
})
