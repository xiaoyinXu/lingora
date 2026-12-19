import { test } from 'node:test'
import assert from 'node:assert/strict'
import { QuickShortcut, validKey, displayKey, defaultKey } from '../build/shortcut.js'
import { Store } from '../build/store.js'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

test('shortcut validation rejects unsafe, duplicate and reserved keys', () => {
  for (const key of [
    '',
    'A',
    'Shift+A',
    'Command+Q',
    'Command+K',
    'Alt+Alt+G',
    'Alt+Command+H',
    'Control+Shift+Command+Enter',
    null,
  ])
    assert.equal(validKey(key), false)
  assert.equal(displayKey('Control+Alt+Shift+Command+G'), '⌃⌥⇧⌘ G')
  assert.equal(displayKey(defaultKey), '⌥ Space')
})
test('global registration preserves previous binding on conflict and storage failure', () => {
  const keys = new Set(['Control+P'])
  const registry = {
    register: (key) => {
      if (keys.has(key)) return false
      keys.add(key)
      return true
    },
    unregister: (key) => keys.delete(key),
  }
  const service = new QuickShortcut(
    registry,
    () => {},
    undefined,
    (key) => {
      if (key === 'Alt+S') throw Error()
    },
  )
  for (const key of ['Control+P', 'Alt+S', 'Alt+Alt+Space']) assert.throws(() => service.change(key))
  assert.deepEqual([...keys], ['Control+P', defaultKey])
  service.change('Control+Alt+F')
  assert.deepEqual([...keys], ['Control+P', 'Control+Alt+F'])
  service.change('')
  assert.equal(service.status().registered, false)
  assert.deepEqual([...keys], ['Control+P'])
})
test('disabled and customized shortcuts persist across SQLite reopens', (t) => {
  const dir = mkdtempSync(join(tmpdir(), 'lingora-keys-'))
  t.after(() => rmSync(dir, { recursive: true, force: true }))
  const open = () => new Store(join(dir, 'lingora.db'), 'resources/dictionary.db')
  let db = open()
  assert.equal(db.readShortcut(), undefined)
  for (const key of ['Alt+G', '', 'Alt+Space']) {
    db.writeShortcut(key)
    db.close()
    db = open()
    assert.equal(db.readShortcut(), key)
  }
  db.close()
})
