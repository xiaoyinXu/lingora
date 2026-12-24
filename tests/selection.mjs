import test from 'node:test'
import assert from 'node:assert/strict'
import {
  classify,
  excluded,
  selectionDefaults,
  validateSelection,
  shortcutReadsSelection,
  shouldTranslate,
  panelBounds,
  resizeBounds,
  edges,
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

test('selection shortcut works with smart and toolbar modes but honors the opt-out', () => {
  for (const mode of ['smart', 'toolbar', 'shortcut', 'service']) {
    assert.equal(shortcutReadsSelection({ ...selectionDefaults, mode }), mode !== 'service')
    assert.equal(shortcutReadsSelection({ ...selectionDefaults, mode, enabled: false }), false)
  }
})

test('automatic translation only follows explicit requests for phrases or Chinese', () => {
  const defaults = { ...selectionDefaults }
  assert.equal(defaults.autoTranslate, true)
  for (const trigger of ['gesture', 'hotkey', 'service']) {
    for (const kind of ['word', 'en', 'zh']) {
      assert.equal(shouldTranslate(defaults, trigger, kind), trigger !== 'gesture' && kind !== 'word')
      assert.equal(shouldTranslate({ ...defaults, autoTranslate: false }, trigger, kind), false)
      assert.equal(shouldTranslate({ ...defaults, enabled: false }, trigger, kind), false)
    }
  }
  assert.equal(shouldTranslate({ ...defaults, mode: 'service' }, 'hotkey', 'zh'), false)
})
test('older selection preferences migrate without losing exclusions and accept opt-out', () => {
  const { autoTranslate, ...legacy } = { ...selectionDefaults, readAloud: true, excluded: 'Private' }
  assert.deepEqual(validateSelection(legacy), { ...legacy, autoTranslate: true })
  assert.equal(validateSelection({ ...legacy, autoTranslate: false }).autoTranslate, false)
  for (const bad of ['true', 0, null])
    assert.throws(() => validateSelection({ ...legacy, autoTranslate: bad }))
})

test('a dragged toolbar stays anchored during expansion and fits negative display coordinates', () => {
  const area = { x: -1440, y: 24, width: 1440, height: 876 }
  const point = { x: -650, y: 180 }
  assert.deepEqual(panelBounds(point, area, 70, 212, true), { ...point, width: 212, height: 70 })
  assert.deepEqual(panelBounds(point, area, 280, 392, true), { ...point, width: 392, height: 280 })
  assert.deepEqual(panelBounds({ x: -40, y: 800 }, area, 500, 392, true), {
    x: -400,
    y: 432,
    width: 392,
    height: 460,
  })
})

test('manual sizing anchors all eight handles and clamps to negative display coordinates', () => {
  const area = { x: -1440, y: 25, width: 1440, height: 875 }
  const start = { x: -1100, y: 200, width: 500, height: 300 }
  for (const edge of edges) {
    const width = edge === 'n' || edge === 's' ? 500 : 680
    const height = edge === 'e' || edge === 'w' ? 300 : 410
    assert.deepEqual(resizeBounds(start, area, edge, { width, height }), {
      x: edge.includes('w') ? -1280 : -1100,
      y: edge.includes('n') ? 90 : 200,
      width,
      height,
    })
  }
  assert.deepEqual(resizeBounds(start, area, 'nw', { width: 9999, height: 9999 }), {
    x: -1432,
    y: 33,
    width: 832,
    height: 467,
  })
  assert.deepEqual(resizeBounds(start, area, 'se', { width: -5, height: 1 }), {
    ...start,
    width: 260,
    height: 148,
  })
  assert.deepEqual(panelBounds({ x: -1100, y: 200 }, area, 2000, 2000, true, true), {
    x: -1432,
    y: 33,
    width: 1424,
    height: 859,
  })
})
test('manual panel size survives a SQLite reopen and resets independently of selection preferences', (t) => {
  const dir = mkdtempSync(join(tmpdir(), 'lingora-size-'))
  t.after(() => rmSync(dir, { recursive: true, force: true }))
  const open = () => new Store(join(dir, 'test.db'), 'resources/dictionary.db')
  let db = open()
  assert.equal(db.readPanelSize(), undefined)
  db.writePanelSize({ x: 50, y: 80, width: 688, height: 530 })
  db.close()
  db = open()
  db.writePanelSize({ width: NaN, height: 400 })
  assert.deepEqual(db.readPanelSize(), { width: 688, height: 530 })
  db.writePanelSize()
  assert.equal(db.readPanelSize(), undefined)
  assert.deepEqual(db.readSelection(), selectionDefaults)
  assert.equal(db.state().events.length, 0)
  db.close()
})
