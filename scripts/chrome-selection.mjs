// Isolated Chrome selection and Electron panel. --packaged exercises the native host.
// --extension also checks the menu registration and invokes its click handler in
// Chrome for Testing. Neither option touches the user's Chrome profile or uses AX.
import { chromium, _electron as electron } from 'playwright-core'
import { createRequire } from 'node:module'
import { spawnSync } from 'node:child_process'
import { binary, origin as extensionOrigin, register } from './chrome-host.mjs'
import { basename, dirname, join } from 'node:path'
import { cpSync, readFileSync, writeFileSync, mkdirSync, rmSync, realpathSync } from 'node:fs'
import { tmpdir } from 'node:os'
import assert from 'node:assert/strict'
import { panelBounds } from '../build/selection.js'
const live = process.argv.includes('--live')
const extension = process.argv.includes('--extension')
const packaged = extension || process.argv.includes('--packaged')
const contents = join(process.cwd(), 'out/Lingora.app/Contents')
const dist = join(packaged ? join(contents, 'Resources/app') : process.cwd(), 'dist')
const app = await electron.launch({
  executablePath: packaged
    ? join(contents, 'MacOS/Lingora')
    : createRequire(import.meta.url)('electron'),
  args: [...(packaged ? [] : ['.']), '--lingora-test'],
})
const profile = await app.evaluate(({ app }) => app.getPath('userData'))
let browser
try {
  mkdirSync('screenshots', { recursive: true })
  let main, panel
  for (let n = 0; n < 80; n++) {
    main = app.windows().find((p) => p.url().endsWith('index.html'))
    panel = app.windows().find((p) => p.url().endsWith('#selection'))
    if (main && panel) break
    await new Promise((r) => setTimeout(r, 100))
  }
  assert.ok(main && panel)
  panel.setDefaultTimeout(5000)
  await panel.waitForSelector('.selectionRoot', { state: 'attached' })
  await panel.evaluate(() => {
    window.lingora.listenSelection((item) => (window.captured = item))
  })
  const info = await main.evaluate(() => window.lingora.selectionInfo(false))
  assert.ok(info.available)
  const change = (values) =>
    main.evaluate((prefs) => window.lingora.saveSettings(undefined, undefined, prefs), {
      ...info.prefs,
      ...values,
    })
  const state = () => main.evaluate(async () => (await window.lingora.run({ op: 'state' })).state)
  console.log('AX permission:', info.trusted)
  const viewport = { width: 1080, height: 780 }
  let page, worker, launchTestChrome
  if (extension) {
    const dir = join(profile, 'chrome-test')
    // Simulate a confirmed permission in the disposable test profile, never in the user profile.
    const path = join(profile, 'test-addon')
    cpSync(join(process.cwd(), 'chrome'), path, { recursive: true })
    const file = join(path, 'manifest.json')
    const manifest = JSON.parse(readFileSync(file, 'utf8'))
    manifest.host_permissions = manifest.optional_host_permissions
    writeFileSync(file, JSON.stringify(manifest))
    register(dir)
    launchTestChrome = () =>
      chromium.launchPersistentContext(dir, {
        channel: 'chromium',
        headless: true,
        viewport,
        deviceScaleFactor: 1.5,
        env: { ...process.env, LINGORA_CHROME_TEST_DIR: profile },
        args: ['--disable-extensions-except=' + path, '--load-extension=' + path],
      })
    browser = await launchTestChrome()
    worker =
      browser.serviceWorkers()[0] ?? (await browser.waitForEvent('serviceworker', { timeout: 12000 }))
    assert.equal(worker.url(), extensionOrigin + 'menu.js')
    page = await browser.newPage()
    // Updating an unknown menu item would fail. Test the real registration.
    await worker.evaluate(async () => {
      for (let i = 0; i < 40; i++) {
        try {
          await chrome.contextMenus.update('lingora-selection', { enabled: true })
          return
        } catch {
          await new Promise((resolve) => setTimeout(resolve, 50))
        }
      }
      throw Error('Missing menu item')
    })
    console.log('Chrome extension registered the selection menu')
  } else {
    browser = await chromium.launch({ channel: 'chrome', headless: true })
    page = await browser.newPage({ viewport, deviceScaleFactor: 1.5 })
    console.log('Chrome', browser.version())
  }
  page.setDefaultTimeout(5000)
  page.on('pageerror', (e) => console.error(e))
  async function deliver(text) {
    if (worker)
      return worker.evaluate(
        (selectionText) => lookup({ selectionText, menuItemId: 'lingora-selection' }),
        text,
      )
    const data = Buffer.from(JSON.stringify({ text }))
    const header = Buffer.alloc(4)
    header.writeUInt32LE(data.length)
    const reply = spawnSync(binary, [extensionOrigin], {
      input: Buffer.concat([header, data]),
      env: { ...process.env, LINGORA_CHROME_TEST_DIR: profile },
      timeout: 6000,
    })
    assert.equal(reply.status, 0, String(reply.error ?? reply.stderr))
    assert.equal(reply.stdout.readUInt32LE(0), reply.stdout.length - 4)
    return JSON.parse(reply.stdout.subarray(4).toString()).status
  }
  // Only our local files may access the test bridge. No requests go to a live site.
  const origin = 'http://lingora.test'
  await page.route('**/*', (route) => {
    const { origin: host, pathname: path } = new URL(route.request().url())
    if (host !== origin) return route.abort()
    if (path === '/') return route.fulfill({ path: 'scripts/reading.html' })
    if (/^\/(index\.html|assets\/[\w.-]+\.(js|css))$/.test(path))
      return route.fulfill({ path: join(dist, path) })
    return route.abort()
  })
  await page.exposeBinding('perform', async ({ frame }, action) => {
    assert.equal(frame.url(), origin + '/index.html#selection')
    if (action.op === 'ai' || action.op === 'discuss') {
      // This iframe mirrors the real Electron UI. Never issue two SDK requests.
      const existing = (await state()).events.find((e) =>
        action.op === 'discuss'
          ? e.type === 'discuss' && e.source === action.text + '\n\n' + action.question
          : e.type === action.task && e.source === action.text,
      )
      assert.ok(existing)
      return { answer: existing.result }
    }
    assert.ok(['save', 'lookup'].includes(action.op))
    return panel.evaluate((a) => window.lingora.run(a), action)
  })
  await page.addInitScript(() => {
    if (window === top) return
    window.lingora = {
      language: async () => 'en',
      onLanguage: () => () => {},
      onManualResize: () => () => {},
      listenSelection(fn) {
        window.deliver = fn
        return () => {}
      },
      panel(action, id, h, w) {
        if (action === 'resize') {
          window.frameElement.style.height = h + 'px'
          window.frameElement.style.width = w + 'px'
        }
      },
      run: (action) => window.perform(action),
    }
  })
  await page.goto(origin)
  await page.evaluate(() => {
    const frame = document.createElement('iframe')
    frame.src = '/index.html#selection'
    frame.style.cssText = 'position:fixed;border:none;width:392px;height:1px;left:-500px;top:0'
    document.body.appendChild(frame)
  })
  const frame = page.frames()[1]
  await frame.waitForSelector('.selectionRoot', { state: 'attached' })
  let last = 0
  const emit = (text, point, kind = 'gesture') =>
    app.evaluate(
      ({ ipcMain }, event) => {
        ipcMain.emit('lingora-example', {}, event)
      },
      { kind, text, pid: 123456, name: 'Google Chrome', bundle: 'com.google.Chrome', ...point },
    )
  async function receive() {
    await panel.waitForFunction((id) => window.captured?.id > id, last)
    const item = await panel.evaluate(() => window.captured)
    last = item.id
    return item
  }
  const geometry = () =>
    app.evaluate(({ BrowserWindow, screen }) => {
      const win = BrowserWindow.getAllWindows().find((w) =>
        w.webContents.getURL().endsWith('#selection'),
      )
      const bounds = win.getBounds()
      return { bounds, area: screen.getDisplayMatching(bounds).workArea }
    })
  async function checkPair(source, target) {
    assert.equal(await panel.locator('.selectionSource').textContent(), source)
    assert.equal(await panel.locator('.selectionAnswer').textContent(), target)
    assert.equal(await panel.locator('.selectionPair button').count(), 5)
  }
  async function dragPanel() {
    const { bounds, area } = await geometry()
    const grip = panel.locator('.edge-n')
    const box = await grip.boundingBox()
    const x = Math.round(box.x + box.width / 2),
      y = Math.round(box.y + box.height / 2)
    const to = { x: area.x + (bounds.x === area.x + 50 ? 120 : 50), y: area.y + 60 }
    await panel.mouse.move(x, y)
    await panel.mouse.down()
    // Offscreen Electron has no real screen cursor. Supply the absolute destination.
    await grip.dispatchEvent('pointermove', {
      buttons: 1,
      pointerId: 1,
      screenX: to.x + x,
      screenY: to.y + y,
    })
    await panel.mouse.up()
    const moved = (await geometry()).bounds
    assert.deepEqual({ x: moved.x, y: moved.y }, to)
    return to
  }
  async function shot(target, passive = false) {
    await frame.evaluate(() => {
      window.deliver(null)
      window.frameElement.style.left = '-500px'
    })
    const span = page.locator('#' + target)
    await span.scrollIntoViewIfNeeded()
    const box = await span.boundingBox()
    const x = box.x + box.width * (target === 'word' ? 0.5 : 1) - 1,
      y = box.y + box.height / 2
    if (target === 'word') await span.dblclick()
    else {
      await page.mouse.move(box.x + 1, y)
      await page.mouse.down()
      await page.mouse.move(x, y, { steps: 18 })
      await page.mouse.up()
    }
    const text = await page.evaluate(() => getSelection().toString().trim())
    assert.equal(text, await span.innerText())
    if (!passive) {
      if (packaged) assert.equal(await deliver(text), 'ok')
      else await emit(text, { x, y }, 'hotkey')
    }
    const item = await receive()
    assert.equal(item.text, text)
    assert.equal(item.kind, { word: 'word', sentence: 'en', chinese: 'zh' }[target])
    assert.equal(item.autoTranslate, live && !passive && target !== 'word')
    if (item.autoTranslate) {
      await panel.locator('.selectionAnswer,.helperMessage').first().waitFor({ timeout: 100000 })
      const event = (await state()).events[0]
      assert.equal(
        event.type,
        target === 'sentence' ? 'zh' : 'en',
        await panel.locator('body').innerText(),
      )
      assert.equal(event.source, text)
      assert.match(event.result, target === 'sentence' ? /\p{Script=Han}/u : /[A-Za-z]/)
      await checkPair(text, event.result)
      console.log('Automatically translated', event.result)
    }
    await frame.evaluate((data) => window.deliver(data), item)
    if (item.autoTranslate) await frame.locator('.selectionAnswer').waitFor()
    const selector = target === 'word' ? '.sense' : '.selectionBar'
    assert.equal(await frame.locator(selector).innerText(), await panel.locator(selector).innerText())
    if (target === 'word') {
      const canTakeFocus = () =>
        app.evaluate(({ BrowserWindow }) =>
          BrowserWindow.getAllWindows()
            .find((w) => w.webContents.getURL().endsWith('#selection'))
            .isFocusable(),
        )
      assert.equal(await canTakeFocus(), false)
      const speaker = panel.getByRole('button', { name: 'Read aloud', exact: true })
      await speaker.click()
      await speaker.waitFor({ timeout: 10000 })
      assert.equal(await canTakeFocus(), false)
      assert.equal(await page.evaluate(() => getSelection().toString().trim()), text)
      assert.equal(await page.evaluate(() => document.hasFocus()), true)
      console.log('Read aloud kept the panel non-focusable and Chrome selection intact')
    }
    await capture((passive ? 'passive-' : '') + target, { x, y })
    console.log('Chrome selected', text, '→', await frame.locator(selector).innerText())
    return { x, y }
  }
  async function capture(name, { x, y }) {
    const { width, height } = await frame.locator('.selectionWrap').boundingBox()
    const bounds = panelBounds({ x, y }, { x: 0, y: 0, ...viewport }, height, width)
    await page.locator('iframe').evaluate((el, { x, y }) => {
      el.style.left = x + 'px'
      el.style.top = y + 'px'
    }, bounds)
    await page.screenshot({
      path: 'screenshots/chrome-' + name + '.png',
    })
  }
  assert.equal(info.prefs.autoTranslate, true)
  if (extension) {
    const popup = await browser.newPage()
    await page.bringToFront()
    await popup.goto(extensionOrigin + 'popup.html')
    const all = popup.locator('#all')
    const current = popup.locator('#current')
    await popup.locator('#all:enabled').waitFor({ timeout: 4000 })
    const popupShot = async (name) => {
      const height = await popup.evaluate(() => document.body.offsetHeight + 36)
      await popup.screenshot({
        path: 'screenshots/chrome-' + name + '.png',
        clip: { x: 0, y: 0, width: 308, height },
      })
    }
    await popupShot('permission')
    await all.click()
    await popup.locator('#all[aria-pressed=true]').waitFor({ timeout: 4000 })
    assert.equal(await current.getAttribute('aria-pressed'), 'true')
    await popupShot('popup')
    await page.bringToFront()
    await shot('word', true)
    const anchor = await shot('sentence', true)
    const button = (root, name) => root.getByRole('button', { name, exact: true })
    for (const label of ['Translate', 'Summarize', 'Chat']) {
      assert.equal(await button(panel, label).isVisible(), true)
    }
    assert.equal(await panel.locator('.selectionSource').count(), 0)
    assert.equal(await panel.locator('.selectionChat').isVisible(), false)
    const translate = panel.getByRole('button', { name: 'Translate', exact: true })
    await translate.waitFor()
    assert.ok((await geometry()).bounds.width < 392)
    const to = await dragPanel()
    assert.equal((await state()).events.length, 0)
    if (live) {
      await translate.click()
      await panel.locator('.selectionAnswer').waitFor({ timeout: 100000 })
      const { events } = await state()
      assert.equal(events.length, 1)
      assert.equal(events[0].type, 'zh')
      await checkPair(await page.locator('#sentence').innerText(), events[0].result)
      const { x, y, width } = (await geometry()).bounds
      assert.deepEqual({ x, y }, to)
      assert.equal(width, 392)
      await dragPanel()
      console.log('Single-click translation, bilingual text and drag before and after expansion passed')
      await button(panel, 'Summarize').click()
      const summary = '.selectionAnswer[data-task=summary]'
      await panel.locator(summary).waitFor({ timeout: 100000 })
      const result = await panel.locator(summary).innerText()
      assert.match(result, /\p{Script=Han}/u)
      await button(frame, 'Summarize').click()
      await frame.locator(summary).waitFor()
      assert.equal(await frame.locator(summary).innerText(), result)
      await capture('summary', anchor)
      console.log('Summary', result)
      for (const root of [panel, frame]) await button(root, 'Chat').click()
      assert.equal((await state()).events.length, 2)
      assert.equal(
        await panel.locator('.selectedPassage').innerText(),
        await page.locator('#sentence').innerText(),
      )
      for (const [i, q] of [
        '这里的 the way 可以怎么改写？请简短回答。',
        '用你刚才的改写给我一个完整的英文句子。',
      ].entries()) {
        for (const root of [panel, frame]) {
          await root.locator('.selectionCompose textarea').fill(q)
          if (i === 0) await root.locator('.selectionCompose textarea').press('Enter')
          else await button(root, 'Send').click()
          await root
            .locator('.selectionReply')
            .nth(i)
            .waitFor({ timeout: root === panel ? 100000 : 5000 })
        }
        const reply = await panel.locator('.selectionReply').nth(i).innerText()
        console.log('Selection chat', reply)
        assert.equal(reply, await frame.locator('.selectionReply').nth(i).innerText())
        if (i === 0) await capture('selection-chat', anchor)
      }
      assert.equal((await state()).chat.length, 0)
      await translate.click()
      await checkPair(await page.locator('#sentence').innerText(), events[0].result)
      await button(panel, 'Chat').click()
      assert.equal(await panel.locator('.selectionReply').count(), 2)
      assert.equal((await state()).events.length, 4)
      console.log('Switching actions, contextual follow-up, history and isolation passed')
    }
    await panel.getByRole('button', { name: 'Close' }).click()
    await frame.evaluate(() => {
      window.deliver(null)
      window.frameElement.style.left = '-500px'
    })
    await current.click()
    await popup.locator('#current[aria-pressed=false]').waitFor({ timeout: 4000 })
    assert.equal(await all.getAttribute('aria-pressed'), 'true')
    await page.bringToFront()
    await page.locator('#word').dblclick()
    await panel.waitForTimeout(550)
    assert.equal(await panel.evaluate(() => window.captured), null)
    // A new page on a different origin still receives the menu automatically.
    const other = await browser.newPage()
    await other.route('**/*', (route) =>
      route.request().url() === 'https://reading.test/'
        ? route.fulfill({ path: 'scripts/reading.html' })
        : route.abort(),
    )
    await other.goto('https://reading.test/')
    await other.bringToFront()
    await other.locator('#word').dblclick()
    assert.equal((await receive()).text, 'deliberate')
    await panel.getByRole('button', { name: 'Close' }).click()
    await other.close()
    await page.bringToFront()
    await popup.reload()
    await popup.locator('#current[aria-pressed=false]:enabled').waitFor()
    assert.equal(await all.getAttribute('aria-pressed'), 'true')
    await current.click()
    await popup.locator('#current[aria-pressed=true]').waitFor({ timeout: 4000 })
    await page.bringToFront()
    await page.locator('#word').dblclick()
    assert.equal((await receive()).text, 'deliberate')
    await panel.getByRole('button', { name: 'Close' }).click()
    await all.click()
    await popup.locator('#all[aria-pressed=false]').waitFor({ timeout: 4000 })
    await popup.close()
    await page.bringToFront()
    await page.locator('#word').dblclick()
    await panel.waitForTimeout(550)
    assert.equal(await panel.evaluate(() => window.captured), null)
    console.log('All sites, new HTTPS tab, HTTP opt-out, popup reload, re-enable and global off passed')
    console.log('Site selection on/off, trusted double-click, drag and no passive translation passed')
  }
  if (!live) await change({ autoTranslate: false })
  await shot('word')
  assert.equal(await panel.locator('.selectionReply').count(), 0)
  const confirmed = extension && live ? 4 : 0
  assert.equal((await state()).events.length, confirmed)
  await frame.getByRole('button', { name: 'Save to Vocabulary' }).click()
  await frame.getByText('Saved to Vocabulary').waitFor()
  assert.equal((await state()).saved[0].front, 'deliberate')
  await shot('sentence')
  await shot('chinese')
  const point = { x: 100, y: 160 }
  if (live) {
    assert.equal((await state()).events.length, 3 + confirmed)
    for (const [target, trigger] of [
      ['sentence', 'hotkey'],
      ['chinese', 'service'],
    ]) {
      const text = await page.locator('#' + target).innerText()
      await emit(text, point, trigger)
      assert.equal((await receive()).autoTranslate, true)
      await panel.locator('.selectionAnswer').waitFor()
      assert.equal((await state()).events[0].source, text)
    }
    assert.equal((await state()).events.length, 5 + confirmed)
  } else assert.equal((await state()).events.length, 1)
  await change({ autoTranslate: false })
  await emit('No automatic request.', point, 'hotkey')
  assert.equal((await receive()).autoTranslate, false)
  await panel.getByRole('button', { name: 'Translate', exact: true }).waitFor()
  await panel.getByRole('button', { name: 'Close' }).click()
  await panel.waitForFunction(() => window.captured === null)
  for (const prefs of [
    { enabled: false },
    { excluded: 'Google Chrome' },
    { mode: 'service' },
    { mode: 'shortcut' },
  ]) {
    await change(prefs)
    await emit('robust', point)
    await panel.waitForTimeout(420)
    assert.equal(await panel.evaluate(() => window.captured), null)
  }
  if (packaged) {
    await change({ enabled: false })
    assert.equal(await deliver('deliberate'), 'disabled')
    await change({ excluded: 'Google Chrome' })
    assert.equal(await deliver('deliberate'), 'disabled')
    await change({ mode: 'toolbar' })
    assert.equal(await deliver('123'), 'invalid')
    assert.equal(await deliver('a'.repeat(5001)), 'invalid')
    assert.equal(await deliver('curiosity'), 'ok')
    assert.equal((await receive()).entry.word, 'curiosity')
    console.log('Native messaging, input limits, privacy and direct lookup passed')
  }
  await change({ mode: 'service' })
  await emit('curiosity', point, 'service')
  assert.equal((await receive()).entry.word, 'curiosity')
  await change({ mode: 'toolbar' })
  await emit('deliberate', point)
  const toolbar = await receive()
  assert.ok(!toolbar.auto && toolbar.saved)
  await panel.getByRole('button', { name: 'Look up', exact: true }).click()
  await panel.locator('.sense').waitFor()
  assert.match(await panel.locator('.sense').innerText(), /深思熟虑/)
  console.log('Saved, dismissed, disabled, excluded, service and toolbar checks passed')
  if (extension) {
    await panel.getByRole('button', { name: 'Close' }).click()
    await change({ mode: 'smart' })
    const popup = await browser.newPage()
    await page.bringToFront()
    await popup.goto(extensionOrigin + 'popup.html')
    // Migrate a single-site opt-in to global coverage before restarting.
    await popup.locator('#current[aria-pressed=false]:enabled').click()
    await popup.locator('#current[aria-pressed=true]:enabled').waitFor()
    assert.equal(await popup.locator('#all').getAttribute('aria-pressed'), 'false')
    await popup.locator('#all:enabled').click()
    await popup.locator('#all[aria-pressed=true]:enabled').waitFor()
    await popup.locator('#current[aria-pressed=true]:enabled').click()
    await popup.locator('#current[aria-pressed=false]:enabled').waitFor()
    assert.equal(
      await popup.evaluate(async () => (await chrome.scripting.getRegisteredContentScripts()).length),
      1,
    )
    await browser.close()
    browser = await launchTestChrome()
    const resumed = await browser.newPage()
    await resumed.route('**/*', (route) =>
      ['http://lingora.test/', 'https://reading.test/'].includes(route.request().url())
        ? route.fulfill({ path: 'scripts/reading.html' })
        : route.abort(),
    )
    await resumed.bringToFront()
    await resumed.goto('http://lingora.test/')
    await resumed.locator('#word').dblclick()
    await panel.waitForTimeout(600)
    assert.equal(await panel.evaluate(() => window.captured), null)
    const reopened =
      browser.serviceWorkers()[0] ?? (await browser.waitForEvent('serviceworker', { timeout: 5000 }))
    const restored = await reopened.evaluate(() => chrome.scripting.getRegisteredContentScripts())
    assert.equal(restored.length, 1)
    assert.deepEqual(restored[0].excludeMatches, ['*://lingora.test/*'])
    await resumed.goto('https://reading.test/')
    await resumed.locator('#word').dblclick()
    assert.equal((await receive()).text, 'deliberate')
    console.log('Global selection and site exception survived browser restart')
  }
} finally {
  await browser?.close()
  await app.close()
  if (
    basename(profile).startsWith('lingora-e2e-') &&
    realpathSync(dirname(profile)) === realpathSync(tmpdir())
  )
    rmSync(profile, { recursive: true, force: true })
}
