// Run against the packaged app and its isolated SQLite test profile.
import { _electron as electron } from 'playwright-core'
import { basename, dirname, join } from 'node:path'
import { mkdirSync, readdirSync, realpathSync, rmSync, statSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import assert from 'node:assert/strict'

const app = await electron.launch({
  executablePath: join(process.cwd(), 'out/Lingora.app/Contents/MacOS/Lingora'),
  args: ['--lingora-test'],
})
const profile = await app.evaluate(({ app }) => app.getPath('userData'))
try {
  let panel
  for (let n = 0; n < 100 && !panel; n++) {
    panel = app.windows().find((w) => w.url().endsWith('#selection'))
    if (!panel) await new Promise((r) => setTimeout(r, 100))
  }
  assert.ok(panel)
  panel.setDefaultTimeout(4000)
  await panel.waitForSelector('.selectionRoot', { state: 'attached' })
  const button = (name) => panel.getByRole('button', { name, exact: true })
  const focusable = () =>
    app.evaluate(({ BrowserWindow }) =>
      BrowserWindow.getAllWindows()
        .find((w) => w.webContents.getURL().endsWith('#selection'))
        .isFocusable(),
    )
  const speechFiles = () => readdirSync(profile).filter((name) => name.endsWith('.aiff'))
  async function checkSpeech(label) {
    const previous = speechFiles()
    assert.equal(await focusable(), false)
    await button(label).click()
    await button(label).waitFor({ timeout: 10000 })
    const recorded = speechFiles().find((name) => !previous.includes(name))
    assert.ok(recorded && statSync(join(profile, recorded)).size > 512, label)
    assert.equal(await focusable(), false)
  }
  const bounds = () =>
    app.evaluate(({ BrowserWindow }) =>
      BrowserWindow.getAllWindows()
        .find((w) => w.webContents.getURL().endsWith('#selection'))
        .getBounds(),
    )
  const show = (text, kind = 'service') =>
    app.evaluate(
      ({ ipcMain, screen }, args) => {
        const area = screen.getPrimaryDisplay().workArea
        ipcMain.emit(
          'lingora-example',
          {},
          {
            ...args,
            x: area.x + 240,
            y: area.y + 64,
            name: 'Google Chrome',
            bundle: 'com.google.Chrome',
            pid: 123456,
          },
        )
      },
      { text, kind },
    )
  const blur = () =>
    app.evaluate(({ BrowserWindow }) =>
      BrowserWindow.getAllWindows()
        .find((w) => w.webContents.getURL().endsWith('#selection'))
        .emit('blur'),
    )
  const waitSize = async (width, height) => {
    await panel.waitForFunction(
      ([w, h]) => innerWidth === w && (!h || innerHeight === h),
      [width, height],
      { timeout: 3500 },
    )
    const actual = await bounds()
    assert.equal(actual.width, width)
    if (height) assert.equal(actual.height, height)
    assert.ok(
      await panel.locator('.bubblePanel').evaluate((el) => el.scrollWidth <= el.clientWidth + 1),
    )
  }
  async function capture(name) {
    await panel.mouse.move(2, 2)
    await panel.evaluate(
      () =>
        new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(() => resolve()))),
    )
    const png = await app.evaluate(({ BrowserWindow }) => {
      const wc = BrowserWindow.getAllWindows().find((w) =>
        w.webContents.getURL().endsWith('#selection'),
      ).webContents
      return new Promise((resolve, reject) => {
        const timer = setTimeout(() => reject(Error('No panel paint')), 4000)
        wc.once('paint', (_event, _rect, img) => {
          clearTimeout(timer)
          resolve(img.toPNG().toString('base64'))
        })
        wc.invalidate()
      })
    })
    mkdirSync('screenshots', { recursive: true })
    writeFileSync('screenshots/' + name + '.png', Buffer.from(png, 'base64'))
  }
  async function move(selector) {
    const before = await bounds()
    const handle = panel.locator(selector)
    const box = await handle.boundingBox()
    const x = Math.round(box.x + box.width / 2)
    const y = Math.round(box.y + box.height / 2)
    const target = { ...before, x: before.x + 12, y: before.y + 8 }
    await panel.mouse.move(x, y)
    assert.equal(await panel.evaluate(([x, y]) =>
      getComputedStyle(document.elementFromPoint(x, y)).cursor, [x, y]), 'grab')
    await panel.mouse.down()
    // Replay screen coordinates because offscreen Electron has no OS cursor.
    await handle.dispatchEvent('pointermove', {
      buttons: 1,
      pointerId: 1,
      screenX: target.x + x,
      screenY: target.y + y,
    })
    await panel.mouse.up()
    assert.deepEqual(await bounds(), target, selector)
  }
  async function resize(width, height) {
    const grip = panel.locator('.edge-se')
    const box = await grip.boundingBox()
    const initial = await bounds()
    // Offscreen Chromium has no OS cursor. Replay a pointer delta from the captured edge.
    await grip.evaluate((el) =>
      el.addEventListener(
        'pointerdown',
        (e) => {
          window.startPoint = [e.screenX, e.screenY, e.pointerId]
        },
        { once: true },
      ),
    )
    await panel.mouse.move(box.x + 7, box.y + 7)
    await panel.mouse.down()
    const [x, y, pointerId] = await panel.evaluate(() => window.startPoint)
    await grip.dispatchEvent('pointermove', {
      buttons: 1,
      pointerId,
      screenX: x + width - initial.width,
      screenY: y + height - initial.height,
    })
    await panel.mouse.up()
    await waitSize(width, height)
  }
  const close = async () => {
    await button('Close').click()
    await panel.locator('.selectionWrap').waitFor({ state: 'detached' })
  }
  await show('deliberate')
  await panel.locator('.sense').waitFor()
  await waitSize(392)
  await checkSpeech('Read aloud')
  await button('Pin window').click()
  await blur()
  await show('different', 'gesture')
  await panel.waitForTimeout(450)
  assert.equal(await panel.locator('strong').innerText(), 'deliberate')
  await button('Unpin window').waitFor()
  for (const side of ['n', 's', 'w', 'e']) await move('.edge-' + side)
  await resize(620, 365)
  await move('.selectionBar .grow')
  await move('.edge-w')
  await button('Expand for reading').click()
  await waitSize(760, 590)
  await button('Restore window').click()
  await waitSize(620, 365)
  await close()
  await show('A new selection', 'gesture')
  await button('Pin window').waitFor()
  assert.ok((await bounds()).width < 392)
  await move('.edge-s')
  await button('Chat').click()
  await waitSize(620, 365)
  assert.equal(await focusable(), true)
  await button('Pin window').click()
  await blur()
  await button('Unpin window').click()
  await blur()
  await panel.locator('.selectionWrap').waitFor({ state: 'detached' })
  console.log('Border and toolbar drag, pin, blur, passive selection, close, compact toolbar, resize and restore passed')
  if (process.argv.includes('--live')) {
    const passage =
      'There is a quiet kind of courage in changing your mind. It means letting go of the comfort of being right, long enough to see what you might have missed. Sometimes the most honest answer is simply, “I see it differently now.”'
    await show(passage, 'gesture')
    await button('Translate').click()
    await button('Pin window').click()
    await panel.locator('.selectionAnswer,[role=alert]').first().waitFor({ timeout: 100000 })
    assert.match(await panel.locator('.selectionAnswer').innerText(), /\p{Script=Han}/u)
    await waitSize(620, 365)
    await resize(684, 450)
    await capture('selection-pinned')
    assert.equal(
      await panel
        .locator('.selectionPair .selectionSource,.selectionPair .selectionAnswer')
        .evaluateAll((els) => els.every((el) => el.scrollHeight <= el.clientHeight + 1)),
      true,
    )
    await button('Expand for reading').click()
    await waitSize(760, 590)
    await button('Restore window').click()
    await waitSize(684, 450)
    await close()
  }
  await show('resilient')
  await panel.locator('.sense').waitFor()
  await panel.locator('.edge-e').dblclick()
  await waitSize(392)
  await close()
  await show('curiosity')
  await panel.locator('.sense').waitFor()
  await waitSize(392)
  assert.ok((await bounds()).height < 365)
  await panel.keyboard.press('Escape')
  await panel.locator('.selectionWrap').waitFor({ state: 'detached' })
  console.log('Double-click reset, reopen and Escape passed')

  // A missing definition offers a note field. Only the field needs keyboard focus.
  await show('lingorafocustest', 'gesture')
  await button('Save to Vocabulary').click()
  const note = panel.locator('.manual input')
  await note.waitFor()
  assert.equal(await focusable(), true)
  await note.fill('A manual definition')
  await close()
  assert.equal(await focusable(), false)
  await assert.rejects(panel.evaluate(() => window.lingora.copySelectionText('no selection')))

  // Hold replies in this test process so scrolling is deterministic both during
  // and after each request, without sending any text to Codex.
  await app.evaluate(({ ipcMain }) => {
    ipcMain.removeHandler('request')
    ipcMain.handle('request', (_, action) => {
      if (!['ai', 'discuss'].includes(action.op)) throw Error('Unexpected test request')
      return new Promise((resolve) => {
        ipcMain.once('test-reply', (answer = 'Test response') => resolve({ answer }))
      })
    })
  })
  const outside = (kind) =>
    app.evaluate(({ ipcMain }, kind) => {
      ipcMain.emit('lingora-example', {}, { kind })
    }, kind)
  const scroll = () => outside('scroll')
  const dismissed = () => panel.locator('.selectionWrap').waitFor({ state: 'detached' })
  const finishRequest = async (selector) => {
    await scroll()
    assert.ok(await app.evaluate(({ ipcMain }) => ipcMain.emit('test-reply')))
    const result = panel.locator(selector)
    await result.waitFor()
    await scroll()
    assert.equal(await result.innerText(), 'Test response')
    await button('Pin window').waitFor()
  }
  // Both panels should get the full available height, even for uneven translations.
  const layout = async (sideBySide) => {
    const [left, right] = await panel.locator('.selectionPanes > :visible').evaluateAll((nodes) =>
      nodes.map((node) => node.getBoundingClientRect().toJSON()),
    )
    if (sideBySide) {
      assert.equal(left.right, right.left)
      assert.equal(left.top, right.top)
      assert.equal(left.height, right.height)
    } else {
      assert.ok(left.bottom <= right.top)
    }
    assert.ok(await panel.locator('.bubblePanel').evaluate((el) => el.scrollHeight <= el.clientHeight + 1))
  }
  const passage = 'A change of mind can be a sign of courage. '.repeat(28)
  await show(passage)
  await panel.locator('.selectionPair [role=status]').waitFor()
  await waitSize(760)
  await layout(true)
  await app.evaluate(({ ipcMain }) => ipcMain.emit('test-reply', '改变想法也需要勇气。'.repeat(65)))
  await panel.locator('.selectionAnswer').waitFor()
  await layout(true)
  const original = panel.locator('.selectionSource')
  const translation = panel.locator('.selectionAnswer')
  await original.evaluate((el) => (el.scrollTop = 80))
  assert.equal(await translation.evaluate((el) => el.scrollTop), 0)
  await translation.evaluate((el) => (el.scrollTop = 35))
  assert.equal(await original.evaluate((el) => el.scrollTop), 80)
  assert.equal(await translation.evaluate((el) => el.scrollTop), 35)
  await resize(460, 360)
  await layout(false)
  await resize(792, 523)
  await layout(true)
  await button('Summarize').click()
  await panel.locator('.selectionPair [role=status]').waitFor()
  await layout(true)
  await finishRequest('.selectionAnswer')
  await layout(true)
  await button('Chat').click()
  await layout(true)
  const composer = panel.locator('.selectionCompose textarea')
  const thread = panel.locator('.selectionThread')
  const bottom = await composer.boundingBox()
  const latestVisible = () => panel.waitForFunction(() => {
    const log = document.querySelector('.selectionThread')
    return log.scrollHeight - log.scrollTop - log.clientHeight < 3
  })
  for (let i = 0; i < 2; i++) {
    await composer.fill('What is the point?')
    await composer.press('Enter')
    await panel.locator('.selectionQuestion').nth(i).waitFor()
    await app.evaluate(({ ipcMain }) => ipcMain.emit('test-reply', 'A long answer. '.repeat(60)))
    await panel.locator('.selectionReply').nth(i).waitFor()
    await latestVisible()
    assert.deepEqual(await composer.boundingBox(), bottom)
  }
  assert.equal(await original.evaluate((el) => el.scrollTop), 80)
  await composer.fill('Follow-up draft')
  await resize(460, 360)
  await layout(false)
  await latestVisible()
  await thread.evaluate((el) => (el.scrollTop = 0))
  await panel.waitForFunction(() => document.querySelector('.selectionThread').scrollTop === 0)
  await resize(792, 523)
  await layout(true)
  assert.equal(await thread.evaluate((el) => el.scrollTop), 0)
  await button('Summarize').click()
  await layout(true)
  await button('Chat').click()
  assert.equal(await composer.inputValue(), 'Follow-up draft')
  assert.equal(await panel.locator('.selectionReply').count(), 2)
  console.log('Summary and chat layout, reading position, fixed composer and drafts passed')
  await close()
  await show('改变想法也需要勇气。')
  await panel.locator('.selectionPair [role=status]').waitFor()
  await finishRequest('.selectionAnswer')
  await waitSize(792, 523)
  await layout(true)
  assert.equal(await original.innerText(), '改变想法也需要勇气。')
  await panel.locator('.edge-e').dblclick()
  await waitSize(760)
  await close()
  console.log('Bilingual columns, independent scrolling, narrow stacking and size restore passed')
  await show('A new passage', 'gesture')
  await button('Translate').waitFor()
  await scroll()
  await dismissed()
  await show('A new passage', 'gesture')
  for (const action of ['Translate', 'Summarize']) {
    await button(action).click()
    await panel.locator('.selectionPair [role=status]').waitFor()
    await finishRequest('.selectionAnswer')
    if (action === 'Translate') {
      await checkSpeech('Read aloud')
      await checkSpeech('Read translation')
      // The test profile validates the IPC without touching the system clipboard.
      await panel.evaluate(() => window.lingora.copySelectionText('Test response'))
      assert.equal(await focusable(), false)
    }
  }
  await button('Chat').click()
  const draft = panel.locator('.selectionCompose textarea')
  await draft.fill('What does this mean?')
  await scroll()
  assert.equal(await draft.inputValue(), 'What does this mean?')
  await draft.press('Enter')
  await panel.locator('.selectionQuestion').waitFor()
  await finishRequest('.selectionReply')
  await outside('dismiss')
  await dismissed()
  for (const trigger of ['service', 'hotkey']) {
    await show('A direct translation', trigger)
    await scroll()
    await panel.locator('.selectionPair [role=status]').waitFor()
    await finishRequest('.selectionAnswer')
    await blur()
    await dismissed()
  }
  await show('deliberate', 'gesture')
  await button('Chat').click()
  await button('Look up').click()
  await panel.locator('.wordHeading').waitFor()
  assert.equal(await focusable(), false)
  await checkSpeech('Read aloud')
  await button('Pin window').click()
  await scroll()
  await outside('dismiss')
  await button('Unpin window').click()
  await scroll()
  await dismissed()
  console.log('Scroll during translation, summary and chat, outside click, blur and pin passed')
} finally {
  await app.close()
  if (
    basename(profile).startsWith('lingora-e2e-') &&
    realpathSync(dirname(profile)) === realpathSync(tmpdir())
  )
    rmSync(profile, { recursive: true, force: true })
}
