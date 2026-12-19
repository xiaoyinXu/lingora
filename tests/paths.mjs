import { test } from 'node:test'
import assert from 'node:assert/strict'
import { cpSync, existsSync, mkdtempSync, readdirSync, rmSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { tmpdir } from 'node:os'
import { Store } from '../build/store.js'
import { learningFile } from '../build/paths.js'

function locations(t) {
  const root = mkdtempSync(join(tmpdir(), 'lingora-transfer-'))
  t.after(() => rmSync(root, { recursive: true, force: true }))
  return { old: root, home: join(root, 'home'), other: join(root, 'new-machine') }
}
const dictionary = 'resources/dictionary.db'
test('fresh install uses ~/.lingora and a cold folder copy restores learning data', async (t) => {
  const { home, other, old } = locations(t)
  const file = learningFile(home, old)
  assert.equal(file, join(home, '.lingora', 'lingora.db'))
  const store = new Store(file, dictionary, async () => 'hello')
  await store.run({ op: 'save', item: { front: 'island', back: '岛屿', kind: 'word' } })
  await store.run({ op: 'grade', id: 1, grade: 3 })
  await store.run({ op: 'ai', task: 'en', text: '你好' })
  await store.run({ op: 'ai', task: 'chat', text: 'hello' })
  const before = store.state()
  store.close()
  cpSync(join(home, '.lingora'), join(other, '.lingora'), { recursive: true })
  const restored = new Store(learningFile(other, old), dictionary, async () => {
    throw Error('offline')
  })
  assert.deepEqual(restored.state(), before)
  assert.equal((await restored.run({ op: 'ai', task: 'en', text: '你好' })).cached, true)
  restored.close()
})
test('first migration includes WAL data, leaves old DB intact and never overwrites new DB', async (t) => {
  const { old, home } = locations(t)
  const source = join(old, 'lingora.db')
  const legacy = new Store(source, dictionary)
  await legacy.run({ op: 'lookup', text: 'island' })
  assert.ok(existsSync(source + '-wal'))
  const file = learningFile(home, old)
  legacy.close()
  assert.ok(existsSync(source))
  const fresh = new Store(file, dictionary)
  assert.equal(fresh.state().events[0].source, 'island')
  await fresh.run({ op: 'lookup', text: 'wave' })
  fresh.close()
  const reopened = new Store(learningFile(home, old), dictionary)
  assert.equal(reopened.state().events[0].source, 'wave')
  reopened.close()
})
test('corrupt legacy file cannot publish a partial database', (t) => {
  const { old, home } = locations(t)
  writeFileSync(join(old, 'lingora.db'), 'invalid database file')
  assert.throws(() => learningFile(home, old))
  assert.deepEqual(readdirSync(join(home, '.lingora')), [])
})
