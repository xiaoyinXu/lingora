import test from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { Store } from '../build/store.js'
import { translate, localizeMessage } from '../build/language.js'

test('English is the default. Language persists and invalid writes roll back atomically', async (t) => {
  const dir = mkdtempSync(join(tmpdir(), 'lingora-language-'))
  const open = () => new Store(join(dir, 'learning.db'), 'resources/dictionary.db')
  let store = open()
  t.after(() => {
    store.close()
    rmSync(dir, { recursive: true, force: true })
  })
  assert.equal(store.readLanguage(), 'en')
  await store.run({ op: 'save', item: { kind: 'word', front: 'integrity', back: '正直' } })
  const data = store.state()
  store.savePreferences('Alt+D', undefined, undefined, undefined, 'zh-CN')
  store.close()
  store = open()
  assert.equal(store.readLanguage(), 'zh-CN')
  assert.throws(() => store.savePreferences('Alt+S', undefined, undefined, undefined, 'other'))
  assert.equal(store.readShortcut(), 'Alt+D')
  store.savePreferences(undefined, undefined, undefined, undefined, 'en')
  store.close()
  store = open()
  assert.equal(store.readLanguage(), 'en')
  assert.deepEqual(store.state(), data)
  assert.equal(translate('zh-CN', '设置'), '设置')
  assert.equal(translate('en', '设置'), 'Settings')
  assert.equal(localizeMessage('en', '忘记了'), 'Again')
})
