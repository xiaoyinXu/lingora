// Real Chrome text selection and the compiled Lingora panel, connected to an
// isolated Electron instance. This test replaces only the system selection
// source and window hosting. It neither installs an extension nor uses AX.
import { chromium, _electron as electron } from 'playwright-core'
import { createRequire } from 'node:module'
import { basename, dirname, join } from 'node:path'
import { mkdirSync, rmSync, realpathSync } from 'node:fs'
import { tmpdir } from 'node:os'
import assert from 'node:assert/strict'
import { panelBounds } from '../build/selection.js'
const live = process.argv.includes('--live')
const packaged = process.argv.includes('--packaged')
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
  browser = await chromium.launch({ channel: 'chrome', headless: true })
  const viewport = { width: 1080, height: 780 }
  const page = await browser.newPage({ viewport, deviceScaleFactor: 1.5 })
  page.setDefaultTimeout(5000)
  page.on('pageerror', (e) => console.error(e))
  console.log('Chrome', browser.version())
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
  await page.exposeBinding('perform', ({ frame }, action) => {
    assert.equal(frame.url(), origin + '/index.html#selection')
    assert.ok(
      ['save', 'lookup'].includes(action.op) ||
        (live &&
          action.op === 'ai' &&
          action.task === 'zh' &&
          action.text === 'A good question can change the way we read.'),
    )
    return panel.evaluate((a) => window.lingora.run(a), action)
  })
  await page.addInitScript(() => {
    if (window === top) return
    window.lingora = {
      language: async () => 'en',
      onLanguage: () => () => {},
      listenSelection(fn) {
        window.deliver = fn
        return () => {}
      },
      panel(action, id, h) {
        if (action === 'resize') window.frameElement.style.height = h + 'px'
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
  async function shot(target) {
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
    await emit(text, { x, y })
    const item = await receive()
    assert.equal(item.text, text)
    assert.equal(item.kind, { word: 'word', sentence: 'en', chinese: 'zh' }[target])
    await frame.evaluate((data) => window.deliver(data), item)
    const selector = target === 'word' ? '.sense' : '.selectionBar'
    assert.equal(await frame.locator(selector).innerText(), await panel.locator(selector).innerText())
    const height = await frame.locator('.selectionWrap').evaluate((el) => el.offsetHeight)
    const bounds = panelBounds({ x, y }, { x: 0, y: 0, ...viewport }, height)
    await page.locator('iframe').evaluate((el, { x, y }) => {
      el.style.left = x + 'px'
      el.style.top = y + 'px'
    }, bounds)
    await page.screenshot({ path: 'screenshots/chrome-' + target + '.png' })
    console.log('Chrome selected', text, '→', await frame.locator(selector).innerText())
  }
  await shot('word')
  assert.deepEqual((await state()).events, [])
  await frame.getByRole('button', { name: 'Save to Vocabulary' }).click()
  await frame.getByText('Saved to Vocabulary').waitFor()
  assert.equal((await state()).saved[0].front, 'deliberate')
  await shot('sentence')
  if (live) {
    await frame.getByRole('button', { name: 'To Chinese' }).click()
    await frame.locator('.selectionAnswer,.helperMessage').waitFor({ timeout: 100000 })
    const translation = await frame.locator('.selectionAnswer').innerText()
    assert.match(translation, /\p{Script=Han}/u)
    assert.equal((await state()).events[0].result, translation)
    console.log('Codex translated:', translation)
    await page.screenshot({ path: 'screenshots/chrome-translation.png' })
  }
  await shot('chinese')
  await panel.getByRole('button', { name: 'Close' }).click()
  await panel.waitForFunction(() => window.captured === null)
  const point = { x: 100, y: 160 }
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
} finally {
  await browser?.close()
  await app.close()
  if (
    basename(profile).startsWith('lingora-e2e-') &&
    realpathSync(dirname(profile)) === realpathSync(tmpdir())
  )
    rmSync(profile, { recursive: true, force: true })
}
