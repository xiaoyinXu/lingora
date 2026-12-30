import { _electron as electron } from 'playwright-core'
import { createRequire } from 'node:module'
import {
  readFileSync,
  readdirSync,
  statSync,
  existsSync,
  realpathSync,
  mkdirSync,
  writeFileSync,
  rmSync,
} from 'node:fs'
import assert from 'node:assert/strict'
import { join, basename, dirname } from 'node:path'
import { tmpdir } from 'node:os'
const packaged = process.argv.includes('--packaged')
const executablePath = packaged
  ? process.cwd() + '/out/Lingora.app/Contents/MacOS/Lingora'
  : createRequire(import.meta.url)('electron')
const liveDaily = process.argv.includes('--daily-live')
const app = await electron.launch({
  executablePath,
  args: [...(packaged ? [] : ['.']), '--lingora-test', ...(liveDaily ? ['--daily-live'] : [])],
  env: { ...process.env, LINGORA_TEST_DAILY: readFileSync('tests/fixtures/daily.json', 'utf8') },
  timeout: 18000,
})
const profile = await app.evaluate(({ app }) => app.getPath('userData'))
try {
  assert.ok(existsSync(join(profile, '.lingora', 'lingora.db')))
  assert.ok(!existsSync(join(profile, 'lingora.db')))
  assert.equal(
    await app.evaluate(({ Menu }) =>
      Menu.getApplicationMenu().items.some((x) => x.label === 'Learning Data'),
    ),
    true,
  )
  let main, quick
  for (let i = 0; i < 60; i++) {
    main = app.windows().find((p) => p.url().endsWith('index.html'))
    quick = app.windows().find((p) => p.url().endsWith('#quick'))
    if (main && quick) break
    await new Promise((r) => setTimeout(r, 200))
  }
  if (!main || !quick) throw Error('Missing windows: ' + app.windows().map((p) => p.url()))
  main.setDefaultTimeout(8000)
  for (const p of [main, quick]) {
    p.on('pageerror', (e) => console.error(e))
    await p.waitForSelector(p === quick ? 'textarea' : 'input')
  }
  console.log(
    'Electron',
    await app.evaluate(({ app }) => app.getVersion()),
    'Alt+Space registered',
    await main.evaluate(async () => (await window.lingora.shortcut()).registered),
  )
  mkdirSync('screenshots', { recursive: true })
  async function shot(name, page = main) {
    await page.locator('.toast').waitFor({ state: 'hidden' })
    await page.mouse.move(3, 3)
    await page.waitForTimeout(250)
    const capture = await app.evaluate(
      ({ BrowserWindow }, url) =>
        new Promise((resolve, reject) => {
          const wc = BrowserWindow.getAllWindows().find(
            (w) => w.webContents.getURL() === url,
          ).webContents
          const timer = setTimeout(() => reject(Error('No paint')), 5000)
          wc.once('paint', (_e, _r, img) => {
            clearTimeout(timer)
            resolve(img.toPNG().toString('base64'))
          })
          wc.invalidate()
        }),
      page.url(),
    )
    const buf = Buffer.from(capture, 'base64')
    assert.ok(buf.length > 5000)
    writeFileSync('screenshots/' + name + '.png', buf)
    console.log(name, buf.length)
  }
  async function click(label) {
    await main.getByRole('button', { name: label, exact: true }).first().click()
  }
  const nav = (label) => main.locator('nav').getByText(label, { exact: false }).first().click()
  const run = (action) => main.evaluate((a) => window.lingora.run(a), action)
  const state = async () => (await run({ op: 'state' })).state
  assert.equal((await state()).saved.length, 0)
  const openSettings = async () => {
    const accelerator = await app.evaluate(({ Menu }) => {
      const item = Menu.getApplicationMenu().getMenuItemById('settings')
      item.click()
      return item.accelerator
    })
    assert.equal(accelerator, 'CommandOrControl+,')
    await main.locator('dialog[open]').waitFor()
  }
  const language = () => main.evaluate(() => window.lingora.language())
  const languageSelect = main.locator('.languagePicker select')
  const panel = app.windows().find((p) => p.url().endsWith('#selection'))
  const checkLanguage = async (locale) => {
    for (const page of [main, quick, panel])
      await page.waitForFunction((l) => document.documentElement.lang === l, locale, { timeout: 5000 })
    assert.equal(await language(), locale)
    const menu = await app.evaluate(
      ({ Menu }) => Menu.getApplicationMenu().getMenuItemById('settings').label,
    )
    assert.equal(menu, locale === 'en' ? 'Settings…' : '设置…')
  }
  await checkLanguage('en')
  assert.equal(await main.locator('h1').textContent(), 'Today')
  if (liveDaily) {
    await main.locator('.hero .word, .hero .dailyStatus button').first().waitFor({ timeout: 105000 })
    const daily = (await state()).daily
    assert.ok(daily.edition, daily.error)
  }
  await main.locator('.hero .word').waitFor()
  const { token, ...material } = JSON.parse(
    readFileSync(join(profile, '.lingora', 'daily.json'), 'utf8'),
  )
  assert.match(token, /^[0-9a-f-]{36}$/)
  assert.deepEqual(material, (await state()).daily.edition)
  assert.equal(await main.locator('.hero .word button').first().textContent(), material.lessons[0].word)
  assert.equal(await main.locator('.phrase').textContent(), material.lessons[0].sentence)
  if (liveDaily) {
    console.log('Live daily generation passed', material.day, material.lessons[0])
    await shot('daily-generated')
    if (process.env.LINGORA_PREVIEW_DIR)
      writeFileSync(
        join(process.env.LINGORA_PREVIEW_DIR, 'edition.json'),
        JSON.stringify({ ...material, token }),
      )
  }
  if (liveDaily && process.argv.includes('--draw-live')) {
    const base = material.lessons[0]
    let before = base
    for (const part of ['word', 'sentence']) {
      await click('New ' + part)
      let daily
      for (let i = 0; i < 400; i++) {
        daily = (await state()).daily
        if (daily.draws?.[part] === 'error' || daily.edition.lessons[0][part] !== before[part]) break
        await main.waitForTimeout(250)
      }
      assert.deepEqual(daily.draws, {})
      const next = daily.edition.lessons[0]
      const other = part === 'word' ? 'sentence' : 'word'
      assert.equal(next[other], before[other])
      assert.notEqual(next[part], before[part])
      before = next
      console.log('Generated', part, next[part])
    }
    if (process.env.LINGORA_PREVIEW_DIR)
      writeFileSync(
        join(process.env.LINGORA_PREVIEW_DIR, 'draw.json'),
        JSON.stringify((await state()).daily.edition),
      )
    await shot('daily-draw')
    await click('Back to today’s pair')
    await main.locator('.hero .word').getByText(base.word, { exact: true }).waitFor()
    assert.deepEqual((await state()).daily.edition, material)
  }
  await shot('today-en')
  await shot('quick-en-ui', quick)
  await openSettings()
  await shot('settings-en')
  for (const [name, file] of [
    ['Speech', 'speech'],
    ['Selection', 'selection'],
    ['AI settings', 'ai-settings'],
  ]) {
    await main.locator('.prefsTabs').getByRole('button', { name, exact: true }).click()
    await main.locator('dialog section').waitFor()
    await shot(file + '-en')
  }
  await click('Daily English')
  const prompt = main.locator('#daily-prompt')
  const getDaily = () => main.evaluate(() => window.lingora.dailySettings())
  const initialDaily = await getDaily()
  assert.equal(await prompt.inputValue(), initialDaily.prompt)
  assert.ok(
    await main
      .locator('dialog')
      .evaluate((el) => el.scrollWidth <= el.clientWidth && el.scrollHeight <= el.clientHeight),
  )
  assert.ok(await prompt.evaluate((el) => el.scrollHeight <= el.clientHeight))
  await shot('daily-settings-en')
  await languageSelect.selectOption('zh-CN')
  await main.getByText('自定义提示词', { exact: true }).waitFor()
  assert.ok(await prompt.evaluate((el) => el.scrollHeight <= el.clientHeight))
  await shot('daily-settings-zh')
  await prompt.fill('不要保存这条提示词')
  await click('取消')
  await checkLanguage('en')
  assert.deepEqual(await getDaily(), initialDaily)
  await openSettings()
  await click('Daily English')
  await main.getByLabel('English level').selectOption('C1–C2')
  await main.getByLabel('Writing style').selectOption('Poetic')
  await click('Nature')
  await click('Psychology')
  const custom = '请用海洋意象表达成长中的放手。\nThe sentence must contain the word “tide”.'
  await prompt.fill(custom)
  await click('Speech')
  await click('Daily English')
  assert.equal(await prompt.inputValue(), custom)
  await click('Save')
  await main.locator('dialog').waitFor({ state: 'hidden' })
  const savedDaily = await getDaily()
  assert.deepEqual(savedDaily, {
    level: 'C1–C2',
    style: 'Poetic',
    topics: ['Philosophy', 'Personal growth', 'Nature'],
    prompt: custom,
  })
  assert.deepEqual((await state()).daily.edition, material)
  if (liveDaily && process.argv.includes('--custom-live')) {
    await click('New sentence')
    for (let i = 0; i < 400; i++) {
      const { daily } = await state()
      if (
        daily.draws?.sentence === 'error' ||
        daily.edition.lessons[0].sentence !== material.lessons[0].sentence
      )
        break
      await main.waitForTimeout(250)
    }
    const next = (await state()).daily.edition.lessons[0]
    console.log('Custom generation', next.sentence, next.translation)
    assert.match(next.sentence, /\btide\b/i)
    assert.equal(next.word, material.lessons[0].word)
    await shot('daily-custom-live')
    await click('Back to today’s pair')
    await main.locator('.phrase').getByText(material.lessons[0].sentence, { exact: true }).waitFor()
  }
  await openSettings()
  await click('Daily English')
  assert.equal(await prompt.inputValue(), custom)
  await click('Restore defaults')
  assert.equal(await prompt.inputValue(), initialDaily.prompt)
  await click('Save')
  await main.locator('dialog').waitFor({ state: 'hidden' })
  assert.deepEqual(await getDaily(), initialDaily)
  console.log('Daily preferences, English and Chinese UI, draft, persistence and reset passed')
  for (const name of ['Dictionary', 'Translate', 'AI Tutor', 'Vocabulary', 'Review', 'History']) {
    await nav(name)
    assert.equal(await main.locator('h1').textContent(), name)
    assert.doesNotMatch(await main.locator('main').innerText(), /\p{Script=Han}/u)
    assert.equal(
      await main.locator('main').evaluate((el) => el.scrollWidth <= el.clientWidth),
      true,
      name,
    )
  }
  const quickField = quick.locator('.searchbox textarea')
  const compact = async () => {
    await quick.waitForFunction(
      () => window.innerHeight <= 100 && document.querySelector('textarea')?.value === '',
      null,
      { timeout: 3000 },
    )
    assert.equal(await quick.locator('.lookupBody').innerText(), '')
    assert.equal(await quick.locator('.prompts').count(), 0)
  }
  await main.locator('.shortcut').click()
  const bounds = () =>
    app.evaluate(({ BrowserWindow }) =>
      BrowserWindow.getAllWindows()
        .find((w) => w.webContents.getURL().endsWith('#quick'))
        .getBounds(),
    )
  await compact()
  const initial = await bounds()
  await quickField.fill('resili')
  await quick.locator('.suggestions button').first().waitFor({ timeout: 3000 })
  await quickField.fill('resilient')
  await quickField.press('Enter')
  await quick.locator('.detail .definition').waitFor({ timeout: 3000 })
  await quick.waitForFunction(
    () =>
      window.innerHeight > 180 &&
      window.innerHeight < 310 &&
      document.querySelector('.lookupBody').clientHeight ===
        document.querySelector('.lookupContent').offsetHeight,
    null,
    { timeout: 3000 },
  )
  await shot('quick-resilient', quick)
  const chatField = quick.locator('.selectionCompose textarea')
  const lookupMode = quick.locator('[aria-keyshortcuts="Alt+1"]')
  const chatMode = quick.locator('[aria-keyshortcuts="Alt+2"]')
  const focused = async field => {
    await field.waitFor()
    assert.equal(await field.evaluate(el => el === document.activeElement), true)
  }
  assert.equal(await lookupMode.getAttribute('aria-pressed'), 'true')
  const initialEvents = (await state()).events.length
  await quickField.press('Alt+Digit2')
  await focused(chatField)
  assert.equal(await chatField.inputValue(), '')
  await chatField.fill('How can I politely ask for more time?')
  await chatField.press('Shift+Enter')
  assert.ok((await chatField.inputValue()).endsWith('\n'))
  await chatField.press('Alt+Digit1')
  await focused(quickField)
  assert.equal(await quickField.inputValue(), 'resilient')
  await quick.locator('.detail .definition').waitFor()
  await chatMode.click()
  await focused(chatField)
  assert.equal(await chatField.inputValue(), 'How can I politely ask for more time?\n')
  assert.equal((await state()).events.length, initialEvents)
  await shot('quick-chat-draft', quick)
  if (process.argv.includes('--quick-chat-live')) {
    await chatField.press('Enter')
    await quick.locator('.selectionReply,.helperMessage').first().waitFor({ timeout: 100000 })
    assert.equal(await quick.locator('.helperMessage').count(), 0, await quick.locator('body').innerText())
    const result = await state()
    assert.equal(result.events[0].type, 'quickChat')
    assert.equal(result.events[0].source, 'How can I politely ask for more time?')
    assert.equal(result.chat.length, 0)
    await shot('quick-chat-live', quick)
    await lookupMode.click()
    await quickField.press('Alt+Digit2')
    await quick.locator('.selectionReply').waitFor()
    await chatField.fill('Make it shorter, please.')
    await chatField.press('Enter')
    await quick.locator('.selectionReply').nth(1).waitFor({ timeout: 100000 })
    console.log('Live Quick Chat two turns passed')
  }
  await lookupMode.click()
  await focused(quickField)
  await quick.waitForFunction(() => {
    const body = document.querySelector('.lookupBody')
    return body.clientHeight === document.querySelector('.lookupContent').offsetHeight
  })
  console.log('Quick mode buttons, Option+1/2, focus, draft and lookup preservation passed')
  const expanded = await bounds()
  assert.equal(expanded.y, initial.y)
  assert.equal(expanded.x, initial.x)
  assert.ok(expanded.height > initial.height)
  assert.ok((await state()).events.some((e) => e.type === 'lookup' && e.source === 'resilient'))
  await quick.getByRole('button', { name: 'Clear', exact: true }).click()
  await compact()
  await shot('quick-empty', quick)
  await quickField.press('Alt+Digit2')
  await focused(chatField)
  // Test windows are offscreen. Replay the hide event emitted on dismiss.
  await app.evaluate(({BrowserWindow}) => {
    BrowserWindow.getAllWindows().find(w => w.webContents.getURL().endsWith('#quick')).emit('hide')
  })
  await compact()
  await focused(quickField)
  assert.equal(await chatField.inputValue(), '')
  assert.equal(await quick.locator('.selectionReply').count(), 0)
  assert.equal(await lookupMode.getAttribute('aria-pressed'), 'true')
  await quickField.fill('resilent')
  const suggestions = quick.locator('.suggestions button')
  await suggestions.first().waitFor()
  assert.match(await suggestions.first().innerText(), /resilient/)
  await shot('quick-spelling', quick)
  await quickField.press('ArrowDown')
  await quickField.press('Enter')
  await quick.locator('.detail h2').getByText('resilient', { exact: true }).waitFor()
  await quickField.fill('recieve')
  await quickField.press('Enter')
  await quick.locator('.detail h2').getByText('receive', { exact: true }).waitFor()
  assert.equal(await quickField.inputValue(), 'receive')
  await shot('quick-corrected', quick)
  await quick.locator('.spellingLink').click()
  await suggestions.first().waitFor()
  assert.equal(await quickField.inputValue(), 'recieve')
  assert.ok(!(await state()).events.some((e) => e.source === 'recieve'))
  await suggestions.first().click()
  await quick.locator('.detail h2').getByText('receive', { exact: true }).waitFor()
  await quickField.fill('teh')
  await quickField.press('Enter')
  await quick.locator('.detail h2').getByText('teh', { exact: true }).waitFor()
  assert.match(await quick.locator('.spellingLink').innerText(), /the/)
  await quick.locator('.spellingLink').click()
  await quick.locator('.detail h2').getByText('the', { exact: true }).waitFor()
  console.log('Inline completion, keyboard, automatic correction, undo and exact spelling passed')
  await quickField.fill('What matters most to you?')
  await quick.locator('.quickHint').waitFor()
  await shot('quick-sentence', quick)
  await quickField.fill('incitative')
  await quickField.press('Enter')
  await quick.waitForFunction(
    () => {
      const body = document.querySelector('.lookupBody')
      return (
        window.innerHeight === 480 &&
        body.scrollHeight > body.clientHeight &&
        document.querySelector('footer').getBoundingClientRect().bottom === window.innerHeight
      )
    },
    null,
    { timeout: 4000 },
  )
  await quick.locator('.buttons').scrollIntoViewIfNeeded()
  // Offscreen windows never become visible. Simulate the native hide event.
  await app.evaluate(({ BrowserWindow }) =>
    BrowserWindow.getAllWindows()
      .find((w) => w.webContents.getURL().endsWith('#quick'))
      .emit('hide'),
  )
  await compact()
  await main.locator('.shortcut').click()
  await compact()
  // A second invocation follows the cursor, which can move to a different monitor.
  const reopened = await bounds()
  const area = await app.evaluate(
    ({ screen }) => screen.getDisplayNearestPoint(screen.getCursorScreenPoint()).workArea,
  )
  assert.deepEqual(reopened, {
    width: initial.width,
    height: initial.height,
    x: Math.round(area.x + (area.width - initial.width) / 2),
    y: area.y + Math.max(8, Math.min(Math.round(area.height * 0.3), area.height - 480 - 8)),
  })
  await nav('Dictionary')
  await main.locator('.prompts').getByText('resilient', { exact: true }).waitFor()
  await main.locator('.searchbox input').fill('definately')
  await main.locator('.searchbox input').press('Enter')
  await main.locator('.detail h2').getByText('definitely', { exact: true }).waitFor()
  console.log('Compact quick lookup, scroll limit, hide reset and retained main history passed')
  await nav('Translate')
  const mixed = 'Could you review the 需求文档 and share your feedback by Friday?'
  for (const [line, direction, dest] of [
    [mixed, 'EN → ZH', 'Chinese'],
    ['请检查一下这个 API 的 response 是否正常。', 'ZH → EN', 'English'],
  ]) {
    await main.locator('.editors textarea').fill(line)
    assert.equal(await main.locator('.languages b').innerText(), dest)
    await quickField.fill(line)
    assert.equal(await quick.locator('.searchbox .primary').innerText(), direction)
  }
  await quickField.fill('')
  await main.locator('.languages select').selectOption('zh')
  assert.equal(await main.locator('.languages b').innerText(), 'Chinese')
  await main.locator('.languages select').selectOption('auto')
  console.log('Mixed directions in Quick Search and Translate, including manual override, passed')
  if (process.argv.includes('--mixed-live')) {
    await app.evaluate(
      ({ ipcMain }, text) =>
        ipcMain.emit(
          'lingora-example',
          {},
          {
            kind: 'gesture',
            text,
            name: 'Google Chrome',
            bundle: 'com.google.Chrome',
            pid: 123456,
            x: 300,
            y: 200,
          },
        ),
      mixed,
    )
    await panel.getByRole('button', { name: 'Translate', exact: true }).click()
    await panel.locator('.selectionAnswer,[role=alert]').first().waitFor({ timeout: 100000 })
    const event = (await state()).events[0]
    assert.equal(event.type, 'zh', await panel.locator('body').innerText())
    assert.equal(event.source, mixed)
    assert.match(event.result, /\p{Script=Han}/u)
    assert.equal(await panel.locator('.selectionSource').innerText(), mixed)
    console.log('Mixed selection translated into Chinese:', event.result)
    await shot('selection-mixed', panel)
    await panel.getByRole('button', { name: 'Close' }).click()
  }
  await main.locator('textarea').fill('Keep this draft.')
  await openSettings()
  await languageSelect.selectOption('zh-CN')
  await click('保存')
  await main.locator('dialog').waitFor({ state: 'hidden' })
  await checkLanguage('zh-CN')
  assert.equal(await main.locator('textarea').inputValue(), 'Keep this draft.')
  await nav('今日学习')
  await main.reload()
  await main.getByRole('heading', { name: '今日学习' }).waitFor()
  await checkLanguage('zh-CN')
  assert.deepEqual((await state()).daily.edition, material)
  console.log('English defaults, preview, cancel, language sync, menu and drafts passed')
  if (packaged) {
    const card = () =>
      app.evaluate(({ Menu }) => {
        const item = Menu.getApplicationMenu().getMenuItemById('desktopCard')
        return { on: item.checked, ready: item.enabled }
      })
    const toggle = () =>
      app.evaluate(({ Menu }) => Menu.getApplicationMenu().getMenuItemById('desktopCard').click())
    assert.deepEqual(await card(), { on: false, ready: true })
    await toggle()
    for (let i = 0; i < 150 && !(await card()).ready; i++) await main.waitForTimeout(100)
    assert.deepEqual(await card(), { on: true, ready: true })
    const pair = material.lessons[0]
    for (const [selector, part] of [
      ['.hero', 'word'],
      ['.sentence', 'sentence'],
    ]) {
      const saved = (await state()).saved.find((x) => x.front === pair[part])
      assert.equal(saved.kind, part)
      assert.equal(saved.back, part === 'word' ? pair.pos + ' ' + pair.meaning : pair.translation)
      await main.locator(selector + ' button[aria-label="取消收藏"]').click()
      await main.locator(selector + ' button[aria-label="加入单词本"]').waitFor()
    }
    for (const part of ['word', 'sentence']) {
      const url = 'lingora://bookmark/' + token + '/' + part
      await app.evaluate(({ app }, url) => app.emit('open-url', { preventDefault() {} }, url), url)
      const saved = (await state()).saved.find((x) => x.front === pair[part])
      assert.equal(saved.kind, part)
      await run({ op: 'remove', id: saved.id })
    }
    console.log('Native card bookmarks, main window sync and WidgetKit links passed')
    for (const locale of ['en', 'zh-CN']) {
      await openSettings()
      await languageSelect.selectOption(locale)
      await click(locale === 'en' ? 'Save' : '保存')
      await main.locator('dialog').waitFor({ state: 'hidden' })
      await checkLanguage(locale)
      assert.deepEqual(await card(), { on: true, ready: true })
    }
    await toggle()
    assert.deepEqual(await card(), { on: false, ready: true })
    const files = readdirSync(profile).filter((f) => f.endsWith('.aiff'))
    assert.equal(files.length, 2)
    for (const file of files) assert.ok(statSync(join(profile, file)).size > 4000)
    console.log('Desktop panel started, synthesized word and sentence, and stopped')
  }
  await quickField.fill('figure out')
  await quickField.press('Enter')
  await quick.locator('.detail .definition').waitFor({ timeout: 4000 })
  const previousTranslations = (await state()).events.filter((e) => e.type === 'zh').length
  await quickField.fill('A long sentence without punctuation '.repeat(8))
  await quickField.press('Shift+Enter')
  assert.ok((await quickField.inputValue()).includes('\n'))
  assert.ok((await quickField.inputValue()).length > 160)
  assert.equal((await state()).events.filter((e) => e.type === 'zh').length, previousTranslations)
  await quickField.fill('')
  if (process.argv.includes('--quick-live')) {
    async function quickTranslate(text, task) {
      await quickField.fill(text)
      await quickField.press('Enter')
      await quick.locator('.quickAnswer,.error').first().waitFor({ timeout: 100000 })
      assert.equal(
        await quick.locator('.error').count(),
        0,
        await quick
          .locator('.error')
          .allTextContents()
          .then((v) => v.join()),
      )
      const answer = await quick.locator('.quickAnswer').innerText()
      assert.equal((await state()).events[0].type, task)
      console.log(task, answer)
      await shot('quick-' + task, quick)
      return answer
    }
    const line = 'Who are you when no one is keeping score?'
    await quickTranslate(line, 'zh')
    await quick.getByRole('button', { name: '加入单词本' }).click()
    await quick.getByRole('button', { name: '取消收藏' }).waitFor()
    assert.equal((await state()).saved[0].front, line)
    await quick.getByRole('button', { name: '取消收藏' }).click()
    await quickField.press('Enter')
    await quick.getByText('本地缓存', { exact: true }).waitFor()
    const zh = '你愿意承担什么样的责任？'
    const en = await quickTranslate(zh, 'en')
    await quick.getByRole('button', { name: '加入单词本' }).click()
    await quick.getByRole('button', { name: '取消收藏' }).waitFor()
    assert.equal((await state()).saved[0].front, en)
    await quick.getByRole('button', { name: '取消收藏' }).click()
    await quick.getByRole('button', { name: '打开 Lingora' }).click()
    await main.locator('.editors textarea').waitFor()
    assert.equal(await main.locator('.editors textarea').inputValue(), zh)
    await nav('今日学习')
    await quickField.fill('')
  }
  await shot('welcome')
  assert.ok(await main.locator('.brand').isVisible())
  assert.equal(await main.locator('h1').textContent(), '今日学习')
  assert.ok(await main.locator('.shortcut').evaluate((el) => el.scrollWidth <= el.clientWidth))
  assert.ok(
    (await main.evaluate(async () => (await window.lingora.shortcut()).registered)) ||
      (await main.locator('kbd').textContent()) === '⌘ K',
  )
  await openSettings()
  await shot('settings')
  await click('AI 设置')
  const field = (name) => main.getByLabel(name, { exact: true })
  const currentAI = () => main.evaluate(() => window.lingora.aiSettings())
  await field('默认配置模型').waitFor()
  const ai = await currentAI()
  console.log('Models:', ai.models.length, 'fallback:', ai.fallback)
  await shot('ai-settings')
  const alternate = ai.models.find((m) => m.id !== ai.prefs.base.model && m.efforts.includes('high'))
  if (alternate) await field('中英翻译模型').selectOption(alternate.id)
  await field('中英翻译推理强度').selectOption('high')
  await field('查词讲解 Fast Mode').uncheck()
  await field('本地缓存').uncheck()
  await click('保存')
  await main.locator('dialog').waitFor({ state: 'hidden' })
  const edited = (await currentAI()).prefs
  assert.equal(edited.overrides.translate.effort, 'high')
  if (alternate) assert.equal(edited.overrides.translate.model, alternate.id)
  assert.equal(edited.overrides.explain.fast, false)
  assert.equal(edited.cache, false)
  await openSettings()
  await click('AI 设置')
  await field('中英翻译推理强度').waitFor()
  assert.equal(await field('中英翻译推理强度').inputValue(), 'high')
  await click('中英翻译跟随默认')
  assert.equal(await field('中英翻译推理强度').inputValue(), ai.prefs.base.effort)
  await click('取消')
  assert.deepEqual((await currentAI()).prefs, edited)
  await openSettings()
  await click('AI 设置')
  await field('默认配置模型').waitFor()
  await click('恢复默认')
  await click('保存')
  await main.locator('dialog').waitFor({ state: 'hidden' })
  assert.deepEqual((await currentAI()).prefs, ai.prefs)
  console.log('AI settings and scene overrides passed')
  await openSettings()
  await click('划词助手')
  await main.getByLabel('触发方式').waitFor()
  const autoTranslate = main.getByRole('switch', { name: '右键或快捷键查词时自动翻译' })
  assert.ok(await autoTranslate.isChecked())
  await shot('assistant')
  await autoTranslate.uncheck()
  const selection = await main.evaluate(() => window.lingora.selectionInfo())
  assert.ok(selection.available)
  console.log('Selection integration loaded. AX permission:', selection.trusted)
  await main.getByLabel('触发方式').selectOption('toolbar')
  await main.getByLabel('弹出延迟').press('ArrowRight')
  await click('保存')
  await main.locator('dialog').waitFor({ state: 'hidden' })
  const changed = await main.evaluate(() => window.lingora.selectionInfo())
  assert.equal(changed.prefs.mode, 'toolbar')
  assert.equal(changed.prefs.delay, 400)
  assert.equal(changed.prefs.autoTranslate, false)
  await openSettings()
  await click('划词助手')
  await main.getByLabel('触发方式').waitFor()
  assert.ok(!(await autoTranslate.isChecked()))
  await click('恢复默认')
  assert.ok(await autoTranslate.isChecked())
  await click('保存')
  await main.locator('dialog').waitFor({ state: 'hidden' })
  await openSettings()
  const recorder = main.locator('.recorder')
  await recorder.click()
  await recorder.press('Control+Alt+Shift+G')
  assert.match(await recorder.textContent(), /⌃⌥⇧ G/)
  await click('保存')
  await main.locator('dialog').waitFor({ state: 'hidden' })
  assert.equal(
    await app.evaluate(({ globalShortcut }) => globalShortcut.isRegistered('Control+Alt+Shift+G')),
    true,
  )
  await click('设置')
  await main.getByRole('switch').click()
  await click('保存')
  await main.locator('dialog').waitFor({ state: 'hidden' })
  assert.equal(await main.locator('.shortcut kbd').textContent(), '⌘ K')
  await openSettings()
  await click('恢复默认')
  await click('保存')
  if (await main.evaluate(async () => !(await window.lingora.shortcut()).registered)) {
    await main.locator('dialog [role=alert]').waitFor()
    await click('取消')
    assert.equal(await main.locator('.shortcut kbd').textContent(), '⌘ K')
  } else {
    await main.locator('dialog').waitFor({ state: 'hidden' })
    assert.equal(await main.locator('.shortcut kbd').textContent(), '⌥ Space')
  }
  const openVoice = async () => {
    await openSettings()
    await click('发音')
    await main.locator('#speaker').waitFor()
  }
  const files = () => readdirSync(profile).filter((f) => f.endsWith('.aiff'))
  async function checkVoice(action) {
    const n = files().length
    await action()
    for (let i = 0; i < 120; i++) {
      if (
        files().length > n &&
        statSync(join(profile, files().sort().at(-1))).size > 4000 &&
        !(await main.getByRole('button', { name: /^停止(朗读)?$/ }).count())
      )
        return
      await main.waitForTimeout(100)
    }
    throw Error('No synthesized speech file')
  }
  const voice = main.locator('#speaker')
  const rate = main.locator('#rate')
  await openVoice()
  await shot('pronunciation')
  const original = await voice.inputValue()
  const other = await voice.locator('option').nth(1).getAttribute('value')
  await voice.selectOption(other)
  await click('英音')
  await rate.press('ArrowLeft')
  await rate.press('ArrowLeft')
  assert.equal(await rate.inputValue(), '0.9')
  await checkVoice(() => click('试听'))
  await shot('pronunciation-uk')
  await click('保存')
  await main.locator('dialog').waitFor({ state: 'hidden' })
  await checkVoice(() => main.locator('.word [aria-label="朗读"]').click())
  await checkVoice(() => main.locator('.sentence [aria-label="朗读"]').click())
  await openVoice()
  assert.equal(await rate.inputValue(), '0.9')
  assert.equal(await main.getByRole('button', { name: '英音' }).getAttribute('aria-pressed'), 'true')
  await click('美音')
  assert.equal(await voice.inputValue(), other)
  await click('恢复默认')
  assert.equal(await voice.inputValue(), original)
  await click('取消')
  assert.equal((await main.evaluate(() => window.lingora.pronunciation())).current.accent, 'en_GB')
  await openVoice()
  await click('恢复默认')
  await click('保存')
  await main.locator('dialog').waitFor({ state: 'hidden' })
  assert.equal((await main.evaluate(() => window.lingora.pronunciation())).current.accent, 'en_US')
  console.log('Pronunciation, preview, persistence and playback passed')
  await main.locator('.sentence button[aria-label="加入单词本"]').click()
  await main.locator('.sentence button[aria-label="取消收藏"]').waitFor()
  for (const text of [
    'clarify',
    'compromise',
    'insight',
    'thrive',
    'subtle',
    'serendipity',
    'resilient',
  ]) {
    const { entry } = await run({ op: 'lookup', text })
    await run({ op: 'save', item: { front: entry.word, back: entry.translation, kind: 'word' } })
  }
  await main.locator('.homeSearch input').fill('robust')
  await main.locator('.homeSearch input').press('Enter')
  await main.locator('.detail h2').getByText('robust').waitFor()
  await click('加入单词本')
  await main.getByRole('button', { name: '取消收藏' }).waitFor()
  await shot('dictionary')
  await quick.locator('.searchbox textarea').fill('clarify')
  await quick.locator('.searchbox textarea').press('Enter')
  await quick.locator('.detail h2').waitFor()
  await shot('quick', quick)
  await checkVoice(() => quick.getByRole('button', { name: '朗读' }).click())
  await quick.getByText('打开 Lingora').click()
  await main.locator('.detail h2').getByText('clarify').waitFor()
  await nav('单词本')
  await main.locator('.list .line').nth(8).waitFor()
  await shot('vocabulary')
  await nav('间隔复习')
  await click('显示答案')
  await shot('review')
  await click('简单')
  await main.getByText('显示答案').waitFor()
  assert.equal((await state()).done, 1)
  await click('显示答案')
  await click('记得')
  await main.getByText('显示答案').waitFor()
  await nav('今日学习')
  await shot('today')
  await nav('学习历史')
  await click('复习')
  assert.equal(await main.locator('.list .line').count(), 2)
  await nav('中英翻译')
  await main.locator('textarea').fill('我们一步一步来，先把最重要的事做好。')
  if (process.argv.includes('--ai-live')) {
    const area = main.locator('textarea')
    await area.fill('If I had known you were coming, I would have baked a cake.')
    await click('语法分析')
    await main.locator('.output + .row, .error').first().waitFor({ timeout: 100000 })
    assert.equal(
      await main.locator('.error').count(),
      0,
      await main
        .locator('.error')
        .first()
        .textContent({ timeout: 200 })
        .catch(() => ''),
    )
    assert.equal((await state()).events[0].type, 'grammar')
    await shot('grammar')
    await main.locator('.buttons .primary').click()
    await main.locator('.output + .row, .error').first().waitFor({ timeout: 100000 })
    assert.equal((await state()).events[0].type, 'zh')
    console.log('Live grammar and Fast translation:', (await state()).events[0].result)
    await main.locator('.buttons .primary').click()
    await main.getByText('本地缓存', { exact: true }).waitFor()
    await area.fill('我们一步一步来，先把最重要的事做好。')
  }
  if (process.argv.includes('--live')) {
    async function translate() {
      await main.locator('.buttons .primary').click()
      await main.locator('.output + .row, .error').first().waitFor({ timeout: 100000 })
      assert.equal(
        await main.locator('.error').count(),
        0,
        await main
          .locator('.error')
          .allTextContents()
          .then((s) => s.join()),
      )
      console.log('translation', await main.locator('.output').textContent())
    }
    await translate()
    await shot('translate')
    await click('加入单词本')
    await click('交换语言')
    await translate()
    await nav('AI 对话')
    for (const msg of [
      'I have went to the beach last weekend.',
      'I picked up shells. Where did I say I went?',
    ]) {
      await main.locator('textarea').fill(msg)
      await click('发送')
      await main.locator('.bubble .icon,.error').last().waitFor({ timeout: 100000 })

      await main.waitForFunction(() => !document.querySelector('.spin'), null, { timeout: 100000 })
      assert.equal(await main.locator('.error').count(), 0)
      console.log('chat', (await state()).chat.at(-1).result)
    }
    await shot('tutor')
    await nav('查词')
    await main.locator('.searchbox input').fill('resilient')
    await main.locator('.searchbox input').press('Enter')
    await click('AI 深度讲解')
    await main.locator('.aiAnswer,.error').waitFor({ timeout: 100000 })
    assert.equal(await main.locator('.error').count(), 0)
    await shot('explain')
  }
  await openSettings()
  await languageSelect.selectOption('en')
  await click('Save')
  await main.locator('dialog').waitFor({ state: 'hidden' })
  await checkLanguage('en')
  await nav('History')
  await main.locator('.tabs').getByText('Review', { exact: true }).click()
  assert.equal(await main.locator('.record').count(), 2)
  assert.ok((await main.locator('.record').first().textContent()).includes('Good'))
  await shot('history-en')
  console.log('All interactions passed')
} finally {
  await app.close()
  if (
    basename(profile).startsWith('lingora-e2e-') &&
    realpathSync(dirname(profile)) === realpathSync(tmpdir())
  )
    rmSync(profile, { recursive: true, force: true })
}
