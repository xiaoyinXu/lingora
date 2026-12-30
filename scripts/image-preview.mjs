// Uses generated text samples and a disposable profile. Only --live sends generated samples to Codex.
import { _electron as electron } from 'playwright-core'
import assert from 'node:assert/strict'
import { basename, dirname, join } from 'node:path'
import { readFileSync, mkdirSync, realpathSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
const live = process.argv.includes('--live')
const app = await electron.launch({
  executablePath: join(process.cwd(), 'out/Lingora.app/Contents/MacOS/Lingora'),
  args: ['--lingora-test'],
  env: { ...process.env, LINGORA_TEST_DAILY: readFileSync('tests/fixtures/daily.json', 'utf8') },
})
const profile = await app.evaluate(({ app }) => app.getPath('userData'))
try {
  let main, quick, panel
  for (let i = 0; i < 100; i++) {
    main = app.windows().find((p) => p.url().endsWith('index.html'))
    quick = app.windows().find((p) => p.url().endsWith('#quick'))
    panel = app.windows().find((p) => p.url().endsWith('#selection'))
    if (main && quick && panel) break
    await new Promise((resolve) => setTimeout(resolve, 100))
  }
  for (const page of [main, quick, panel]) {
    page.on('pageerror', (err) => console.error(err))
    page.setDefaultTimeout(10000)
  }
  const english = 'A small act of kindness can change your day.'
  const chinese = '今天的天气很好。'
  async function attach(page, selector, text, drop = false) {
    const sample = await page.locator(selector).evaluate(
      (field, { text, drop }) => {
        const canvas = document.createElement('canvas')
        canvas.width = 1150
        canvas.height = 260
        const ctx = canvas.getContext('2d')
        ctx.fillStyle = '#f4f7f2'
        ctx.fillRect(0, 0, 1150, 260)
        ctx.fillStyle = '#172e29'
        ctx.font = '48px Helvetica, PingFang SC'
        ctx.textAlign = 'center'
        ctx.fillText(text, 575, 145)
        if (drop) {
          ctx.fillStyle = '#169c48'
          ctx.beginPath()
          ctx.moveTo(936, 34)
          ctx.lineTo(1046, 224)
          ctx.lineTo(826, 224)
          ctx.fill()
        }
        const png = Uint8Array.from(atob(canvas.toDataURL().split(',')[1]), (c) => c.charCodeAt(0))
        const data = new DataTransfer()
        data.items.add(new File([png], 'sample.png', { type: 'image/png' }))
        field.dispatchEvent(
          drop
            ? new DragEvent('drop', { dataTransfer: data, bubbles: true, cancelable: true })
            : new ClipboardEvent('paste', { clipboardData: data, bubbles: true, cancelable: true }),
        )
        return canvas.toDataURL().split(',')[1]
      },
      { text, drop },
    )
    await page.getByRole('button', { name: 'Remove image', exact: true }).waitFor()
    if (text)
      assert.ok(
        await page.locator('.imagePreview img').isVisible(),
        await page.locator('.imagePreview').innerText(),
      )
    return sample
  }
  const button = (page, name) => page.getByRole('button', { name, exact: true })
  const log = async (page) => console.log((await page.locator('body').innerText()).slice(-250))
  const state = () => main.evaluate(async () => (await window.lingora.run({ op: 'state' })).state)
  async function shot(page, file) {
    mkdirSync('screenshots', { recursive: true })
    await page.mouse.move(1, 1)
    await page.waitForTimeout(250)
    const data = await app.evaluate(({ BrowserWindow }, url) => {
      const wc = BrowserWindow.getAllWindows().find(
        (w) => w.webContents.getURL() === url,
      ).webContents
      return new Promise((resolve, reject) => {
        const timer = setTimeout(() => reject(Error('No panel paint')), 4000)
        wc.once('paint', (_event, _rect, img) => {
          clearTimeout(timer)
          resolve(img.toPNG().toString('base64'))
        })
        wc.invalidate()
      })
    }, page.url())
    writeFileSync('screenshots/' + file + '.png', Buffer.from(data, 'base64'))
  }
  const answer = async (page, selector) => {
    const target = page.locator(selector)
    await page
      .locator(selector + ',.error,.helperMessage')
      .first()
      .waitFor({ timeout: 100000 })
    await log(page)
    assert.ok(await target.isVisible())
    return target.innerText()
  }
  await main.locator('nav').getByText('Translate').click()
  const openSettings = async () => {
    await app.evaluate(({ Menu }) => {
      Menu.getApplicationMenu().getMenuItemById('settings').click()
    })
    await button(main, 'Image Translation').click()
    await main.locator('.imageOptions').waitFor()
  }
  const save = async () => {
    await main.locator('dialog .primary').click()
    await main.locator('dialog').waitFor({ state: 'hidden' })
  }
  const preferences = () => main.evaluate(() => window.lingora.imageSettings())
  const defaults = { translation: 'smart', quickChat: 'gpt' }
  await openSettings()
  assert.ok(await main.locator('input[value="smart"]').isChecked())
  const chatMode = main.locator('.imageChatPref select')
  assert.equal(await chatMode.inputValue(), 'gpt')
  await shot(main, 'image-settings-en')
  await main.locator('.languagePicker select').selectOption('zh-CN')
  await shot(main, 'image-settings-zh')
  await main.locator('.imageOptions label').nth(1).click()
  await button(main, '取消').click()
  assert.deepEqual(await preferences(), defaults)
  await openSettings()
  await main.locator('.imageOptions label').last().click()
  await chatMode.selectOption('apple')
  await save()
  assert.deepEqual(await preferences(), { translation: 'gpt', quickChat: 'apple' })
  await openSettings()
  await button(main, 'Restore defaults').click()
  await save()
  assert.deepEqual(await preferences(), defaults)
  console.log('Bilingual settings, cancel, save and restore passed')
  const engine = (page) => page.locator('.imagePreview select')
  await attach(main, '.editors textarea', '')
  assert.match(await engine(main).locator('option:checked').innerText(), /Smart.*GPT Vision/)
  await engine(main).selectOption('apple')
  assert.match(await main.locator('.imagePreview').innerText(), /No text detected/)
  await engine(main).selectOption('smart')
  await app.evaluate(({ dialog }) => {
    dialog.showMessageBox = async () => ({ response: 1, checkboxChecked: false })
  })
  await main.locator('.editors textarea').press('Meta+Enter')
  await main.locator('.error').waitFor()
  assert.match(await main.locator('.error').innerText(), /upload canceled/)
  if (live)
    await app.evaluate(({ dialog }) => {
      dialog.showMessageBox = async () => ({ response: 0, checkboxChecked: false })
    })
  await button(main, 'Remove image').click()
  const sample = await attach(main, '.editors textarea', english)
  assert.equal(await main.locator('.editors textarea').inputValue(), english)
  assert.equal((await state()).events.length, 0)
  console.log('Local English OCR, blank-image GPT fallback and canceled upload passed')
  assert.match(await engine(main).locator('option:checked').innerText(), /Smart.*Apple Vision/)
  await engine(main).selectOption('gpt')
  assert.deepEqual(await preferences(), defaults)
  if (live) {
    await main.locator('.editors textarea').press('Meta+Enter')
    await main.locator('.editors .output .spin').waitFor({ state: 'hidden', timeout: 100000 })
    await log(main)
    assert.match(await main.locator('.output').innerText(), /\p{Script=Han}/u)
    await shot(main, 'image-translate')
  }
  await main.locator('.editors textarea').fill('Edited text only')
  assert.equal(await engine(main).count(), 0)
  await attach(quick, '.searchbox textarea', chinese, true)
  assert.match(await quick.locator('.searchbox textarea').inputValue(), /天气很好/)
  assert.ok(await button(quick, 'Translate').isVisible())
  assert.equal(await engine(quick).inputValue(), 'smart')
  await engine(quick).selectOption('apple')
  await shot(quick, 'image-quick')
  console.log('Quick lookup drop, Chinese OCR and direction passed')
  if (live) {
    await quick.locator('.searchbox textarea').press('Enter')
    assert.match(await answer(quick, '.quickAnswer'), /weather|nice|lovely|beautiful/i)
    await shot(quick, 'image-quick-result')
  }
  await button(quick, 'Quick Chat').click()
  assert.equal(await engine(quick).inputValue(), 'gpt')
  assert.match(await quick.locator('footer').innerText(), /Send/)
  await button(quick, 'Lookup / Translate').click()
  assert.equal(await engine(quick).inputValue(), 'apple')
  await button(quick, 'Quick Chat').click()
  assert.equal(await engine(quick).inputValue(), 'gpt')
  await quick
    .locator('.selectionCompose textarea')
    .fill('What color is the triangle? Answer in English.')
  if (live) {
    await quick.locator('.selectionCompose textarea').press('Enter')
    assert.match(await answer(quick, '.selectionReply'), /green/i)
  }
  await shot(quick, live ? 'image-quick-chat' : 'image-quick-draft')
  assert.ok(
    await quick
      .locator('.selectionCompose textarea')
      .evaluate(
        (el) =>
          el.getBoundingClientRect().bottom <=
          document.querySelector('footer').getBoundingClientRect().top,
      ),
  )
  if (live) {
    await quick
      .locator('.selectionCompose textarea')
      .fill('How would I say the sentence more casually?')
    await quick.locator('.selectionCompose textarea').press('Enter')
    await quick.locator('.selectionReply').nth(1).waitFor({ timeout: 100000 })
    console.log('Second Quick Chat reply received')
  }
  await button(quick, 'Remove image').click()
  await button(quick, 'Lookup / Translate').click()
  assert.equal(await quick.locator('.searchbox textarea').inputValue(), '')
  // Stub only the OS chooser. The image file, IPC and Vision recognition are real.
  const file = join(profile, 'fixture.png')
  writeFileSync(file, Buffer.from(sample, 'base64'))
  await app.evaluate(({ dialog }, path) => {
    dialog.showOpenDialog = async () => ({ canceled: false, filePaths: [path] })
  }, file)
  await button(quick, 'Add image').click()
  await button(quick, 'Remove image').waitFor()
  assert.equal(await quick.locator('.searchbox textarea').inputValue(), english)
  await openSettings()
  await main.locator('.imageOptions label').nth(1).click()
  await chatMode.selectOption('apple')
  await save()
  await quick.waitForFunction(
    () => document.querySelector('.imagePreview select').value === 'apple',
  )
  await button(quick, 'Quick Chat').click()
  assert.equal(await engine(quick).inputValue(), 'apple')
  await openSettings()
  await button(main, 'Restore defaults').click()
  await save()
  await quick.waitForFunction(() => document.querySelector('.imagePreview select').value === 'gpt')
  await main.locator('nav').getByText('AI Tutor').click()
  await attach(main, '.compose textarea', english)
  assert.ok(await button(main, 'Send').isEnabled())
  if (live) {
    await main.locator('.compose textarea').press('Enter')
    await main.locator('.chatList .spin').waitFor({ state: 'hidden', timeout: 100000 })
    await log(main)
    assert.match(await main.locator('.bubble:not(.me)').innerText(), /\p{Script=Han}/u)
  }
  await app.evaluate(({ ipcMain }) =>
    ipcMain.emit(
      'lingora-example',
      {},
      {
        text: 'A selected passage',
        kind: 'gesture',
        name: 'Google Chrome',
        bundle: 'com.google.Chrome',
        x: 250,
        y: 150,
        pid: 123456,
      },
    ),
  )
  await button(panel, 'Chat').click()
  await attach(panel, '.selectionCompose textarea', english)
  assert.equal(await engine(panel).inputValue(), 'gpt')
  await panel.locator('.selectionCompose textarea').fill('What does kindness mean here?')
  await shot(panel, 'image-selection-chat')
  if (live) {
    await panel.locator('.selectionCompose textarea').press('Enter')
    await answer(panel, '.selectionReply')
  }
  assert.ok(!JSON.stringify(await state()).includes('base64'))
  console.log('Quick Chat, Tutor and selection chat image inputs passed')
} finally {
  await app.close()
  if (
    basename(profile).startsWith('lingora-e2e-') &&
    realpathSync(dirname(profile)) === realpathSync(tmpdir())
  )
    rmSync(profile, { recursive: true, force: true })
}
