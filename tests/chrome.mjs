import assert from 'node:assert/strict'
import { test } from 'node:test'
import { mkdtempSync, readFileSync, existsSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { runInNewContext } from 'node:vm'
import { register, origin } from '../scripts/chrome-host.mjs'

test('single selection-only Chrome menu sends just selected text to Lingora', async () => {
  const manifest = JSON.parse(readFileSync('chrome/manifest.json', 'utf8'))
  assert.deepEqual(manifest.permissions.sort(), [
    'activeTab',
    'contextMenus',
    'nativeMessaging',
    'scripting',
    'storage',
  ])
  assert.ok(!manifest.content_scripts && !manifest.host_permissions)
  let clicked, passive, startup
  const installed = []
  let allowed = false
  let rules = [{ id: 'lingora-' + encodeURIComponent('https://example.org/*') }]
  const messages = [],
    commands = []
  const chrome = {
    i18n: { getMessage: (name) => name },
    action: { setBadgeText() {}, setTitle() {} },
    contextMenus: {
      removeAll(done) {
        commands.length = 0
        done()
      },
      create(item) {
        commands.push(item)
      },
      onClicked: {
        addListener(handler) {
          clicked = handler
        },
      },
    },
    scripting: {
      getRegisteredContentScripts: async ({ ids }) => rules.filter((r) => ids.includes(r.id)),
    },
    permissions: { contains: async () => allowed },
    storage: { local: { get: async () => ({}) } },
    runtime: {
      onStartup: {
        addListener(fn) {
          startup = fn
        },
      },
      id: 'test',
      onMessage: {
        addListener(fn) {
          passive = fn
        },
      },
      onInstalled: {
        addListener(handler) {
          installed.push(handler)
        },
      },
      sendNativeMessage(host, data) {
        messages.push([host, JSON.stringify(data)])
        return { status: 'ok' }
      },
    },
  }
  const scope = {
    chrome,
    URL,
    importScripts(file) {
      runInNewContext(readFileSync(join('chrome', file), 'utf8'), scope)
    },
  }
  runInNewContext(readFileSync(join('chrome', manifest.background.service_worker), 'utf8'), scope)
  for (const fn of installed) await fn()
  for (const fn of installed) await fn()
  await startup()
  assert.equal(commands.length, 1)
  assert.equal(commands[0].parentId, undefined)
  assert.deepEqual([...commands[0].contexts], ['selection'])
  const info = {
    menuItemId: commands[0].id,
    selectionText: ' deliberate ',
    pageUrl: 'https://example.org/private',
  }
  await clicked({ ...info, menuItemId: 'another' })
  assert.equal(await clicked({ ...info, selectionText: 'x'.repeat(5001) }), 'invalid')
  assert.equal(await clicked(info), 'ok')
  assert.deepEqual(messages, [['local.lingora.lookup', '{"text":"deliberate"}']])
  const send = () =>
    new Promise((resolve) =>
      passive(
        { selection: 'A phrase', text: 'never send this', menuItemId: commands[0].id },
        { id: 'test', tab: {}, frameId: 0, url: info.pageUrl },
        resolve,
      ),
    )
  await send()
  assert.equal(messages.length, 1)
  allowed = true
  await send()
  assert.deepEqual(messages[1], ['local.lingora.lookup', '{"selection":"A phrase"}'])
  rules = [{ id: 'lingora-all-sites', excludeMatches: ['*://example.org/*'] }]
  await send()
  assert.equal(messages.length, 2)
  info.pageUrl = 'http://another.example.org/'
  await send()
  assert.equal(messages.length, 3)
  allowed = false
  await send()
  assert.equal(messages.length, 3)
  allowed = true
  rules = []
  await send()
  assert.equal(messages.length, 3)
  assert.deepEqual(manifest.optional_host_permissions.sort(), ['http://*/*', 'https://*/*'])
})
test('native host setup is repeatable, restricted to the matching extension and removable', (t) => {
  const dir = mkdtempSync(join(tmpdir(), 'lingora-chrome-'))
  t.after(() => rmSync(dir, { recursive: true, force: true }))
  const file = register(dir, process.execPath)
  register(dir, process.execPath)
  assert.deepEqual(JSON.parse(readFileSync(file, 'utf8')).allowed_origins, [origin])
  assert.ok(readFileSync('native/ChromeHost.mm', 'utf8').includes(origin))
  register(dir, process.execPath, true)
  assert.equal(existsSync(file), false)
})
