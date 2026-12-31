import { codexServer } from './ai.js'
import type { ImageSettings } from './image-settings.js'
import { chosenImage, readImage } from './image.js'
import { study } from './reading-service.js'
import { generatePrompts, listenQuiz } from './quiz-service.js'
import { listenChrome } from './chrome.js'
import type { DailySettings } from './daily-settings.js'
import { type Language, type Message, translate } from './language.js'
import type { AISettings } from './ai-settings.js'
import { SelectionAssistant } from './assistant.js'
import { validateSelection, type SelectionSettings } from './selection.js'
import {
  app,
  BrowserWindow,
  globalShortcut,
  ipcMain,
  Menu,
  powerMonitor,
  session,
  dialog,
  shell,
  screen,
} from 'electron'
import { join, dirname } from 'node:path'
import { mkdtempSync, mkdirSync, writeFileSync, renameSync } from 'node:fs'
import { tmpdir, homedir } from 'node:os'
import { MacSpeech, validate } from './speech.js'
import { resolvePreferences, type Pronunciation } from './voice.js'
import { DesktopCard } from './card.js'
import { QuickShortcut } from './shortcut.js'
import { learningFile } from './paths.js'
import { Store, type Action } from './store.js'

const testing = process.argv.includes('--lingora-test')
app.setName('Lingora')
const profileDir = testing
  ? mkdtempSync(join(tmpdir(), 'lingora-e2e-'))
  : join(app.getPath('appData'), 'Lingora')
mkdirSync(profileDir, { recursive: true, mode: 0o700 })
app.setPath('userData', profileDir)
if (testing) app.disableHardwareAcceleration()
const root = app.getAppPath()
let main: BrowserWindow, quick: BrowserWindow, store: Store
let quitting = false
let pickingQuickImage = false
let card: DesktopCard
let assistant: SelectionAssistant
const speech = new MacSpeech(testing ? profileDir : undefined)
const quickWidth = 560
const quickHeight = 98
const maxQuickHeight = 480

function makeWindow(small: boolean) {
  const win = new BrowserWindow({
    title: store.readLanguage() === 'en' ? 'Lingora' : 'Lingora · 语屿',
    show: false,
    backgroundColor: '#fcfcfa',
    ...(small
      ? {
          width: quickWidth,
          height: quickHeight,
          frame: false,
          alwaysOnTop: true,
          resizable: false,
          skipTaskbar: true,
        }
      : {
          width: 1180,
          height: 842,
          minWidth: 930,
          minHeight: 680,
          titleBarStyle: 'hiddenInset',
          trafficLightPosition: { x: 19, y: 18 },
        }),
    webPreferences: {
      preload: join(root, 'build/preload.cjs'),
      sandbox: true,
      contextIsolation: true,
      nodeIntegration: false,
      offscreen: testing,
      backgroundThrottling: !testing,
    },
  })
  win.webContents.setWindowOpenHandler(() => ({ action: 'deny' }))
  win.webContents.on('will-navigate', (event) => event.preventDefault())
  win.on('close', (e) => {
    if (!quitting) {
      e.preventDefault()
      win.hide()
    }
  })
  if (small) {
    if (!testing)
      win.on('blur', () => {
        if (!pickingQuickImage) win.hide()
      })
    win.on('hide', () => {
      if (!quitting) win.webContents.send('ui', 'reset-quick')
    })
  }
  return win
}
function present(win: BrowserWindow) {
  if (!testing) {
    if (win.isMinimized()) win.restore()
    win.show()
    win.focus()
  }
  win.webContents.send('ui', win === quick ? 'focus' : 'refresh')
}
function toggleQuick() {
  if (quick.isVisible()) {
    quick.hide()
    return
  }
  const area = screen.getDisplayNearestPoint(screen.getCursorScreenPoint()).workArea
  // Reserve room below the search field so typing doesn't move it.
  quick.setBounds({
    x: Math.round(area.x + (area.width - quickWidth) / 2),
    y: area.y + Math.max(8, Math.min(Math.round(area.height * 0.3), area.height - maxQuickHeight - 8)),
    width: quickWidth,
    height: quickHeight,
  })
  present(quick)
}

// macOS can deliver a widget link before the learning database is open.
const widgetQueue: string[] = []
let openWidget = (url: string) => {
  if (widgetQueue.length < 8) widgetQueue.push(url)
}
app.on('open-url', (event, url) => {
  event.preventDefault()
  if (url.startsWith('lingora://bookmark/') && url.length < 80) openWidget(url)
})

if (!testing && !app.requestSingleInstanceLock()) app.quit()
else
  app.whenReady().then(async () => {
    session.defaultSession.setPermissionRequestHandler((_contents, _permission, cb) => cb(false))
    let file: string
    try {
      file = learningFile(testing ? profileDir : homedir(), profileDir)
      const generate =
        testing && !process.argv.includes('--daily-live')
          ? async () => process.env.LINGORA_TEST_DAILY || '{}'
          : undefined
      store = new Store(file, join(root, 'resources/dictionary.db'), undefined, generate)
      codexServer.start()
    } catch (error) {
      dialog.showErrorBox(
        'Could not open the Lingora database',
        'Check free disk space and permissions for ~/.lingora.\n' + String(error),
      )
      app.quit()
      return
    }
    const stopQuiz = listenQuiz(
      dirname(file),
      (words, signal) => generatePrompts(words, store.readAI().base, signal),
      (request, signal) => study(request, store.readAI(), signal),
    )
    app.once('before-quit', stopQuiz)
    ipcMain.handle('language', () => store.readLanguage())
    main = makeWindow(false)
    quick = makeWindow(true)
    ipcMain.on('quick-height', ({ sender }, requested: number) => {
      if (sender !== quick.webContents || !Number.isFinite(requested)) return
      const bounds = quick.getBounds()
      const area = screen.getDisplayMatching(bounds).workArea
      const height = Math.min(
        maxQuickHeight,
        area.height - 16,
        Math.max(quickHeight, Math.ceil(requested)),
      )
      const y = Math.max(area.y + 8, Math.min(bounds.y, area.y + area.height - height - 8))
      if (height !== bounds.height || y !== bounds.y) quick.setBounds({ ...bounds, y, height })
    })
    assistant = new SelectionAssistant(main, store, testing)
    for (const win of [main, quick]) {
      win.webContents.on('before-mouse-event', (_, event) => {
        if (event.type === 'mouseDown') assistant.dismissPassive()
      })
    }
    ipcMain.handle('image-settings', () => store.readImages())
    const scanning = new Set<number>()
    ipcMain.handle('scan-image', async ({ sender }, bytes?: Uint8Array) => {
      const win = BrowserWindow.fromWebContents(sender)
      const panel = assistant.isPanel(sender)
      if (!win || (win !== main && win !== quick && !panel)) throw Error('未知窗口')
      const id = sender.id
      if (scanning.has(id)) throw Error('正在识别图片…')
      scanning.add(id)
      try {
        if (bytes === undefined) {
          if (panel) assistant.pickingImage = true
          if (win === quick) pickingQuickImage = true
          const choice = await dialog.showOpenDialog(win, {
            properties: ['openFile'],
            filters: [
              { name: 'Images', extensions: ['png', 'jpg', 'jpeg', 'webp', 'heic', 'tif', 'tiff'] },
            ],
          })
          if (choice.canceled || !choice.filePaths.length) return
          bytes = await chosenImage(choice.filePaths[0])
        }
        return await readImage(bytes)
      } finally {
        scanning.delete(id)
        if (panel) assistant.pickingImage = false
        if (win === quick) pickingQuickImage = false
      }
    })
    function refreshWindows() {
      if (quitting) return
      for (const win of [main, quick]) if (!win.isDestroyed()) win.webContents.send('ui', 'refresh')
    }
    ipcMain.handle('request', async ({ sender }, action: Action) => {
      if (sender !== main.webContents && sender !== quick.webContents && !assistant.isPanel(sender))
        throw Error('未知窗口')
      if (action.op === 'vision' && !store.imageConsent()) {
        const owner = BrowserWindow.fromWebContents(sender)
        if (!owner) throw Error('未知窗口')
        const t = (key: Message) => translate(store.readLanguage(), key)
        const panel = assistant.isPanel(sender)
        if (panel) assistant.pickingImage = true
        if (owner === quick) pickingQuickImage = true
        try {
          const reply = await dialog.showMessageBox(owner, {
            type: 'question',
            message: t('允许将图片发送给 GPT？'),
            detail: t(
              'GPT Vision 会通过 Codex 发送整张图片，包括背景中的信息。之后使用该引擎时不再询问。可切换到 Apple Vision 仅发送文字。',
            ),
            buttons: [t('允许并发送'), t('取消')],
            defaultId: 1,
            cancelId: 1,
          })
          if (reply.response !== 0) throw Error('已取消发送图片。')
          store.allowImages()
        } finally {
          if (panel) assistant.pickingImage = false
          if (owner === quick) pickingQuickImage = false
        }
      }
      const result = await store.run(action)
      if (!['state', 'suggest'].includes(action.op)) {
        if (action.op === 'save' || action.op === 'remove') card.updateDaily()
        refreshWindows()
      }
      return result
    })
    ipcMain.handle('pronunciation', async ({ sender }) => {
      if (sender !== main.webContents) throw Error('只能在主窗口查看发音设置。')
      const { options } = await speech.voices(true)
      return { options, current: resolvePreferences(options, store.readPronunciation()) }
    })
    ipcMain.handle('speak', ({ sender }, text: string, preview?: Pronunciation) => {
      if (sender !== main.webContents && sender !== quick.webContents && !assistant.isPanel(sender))
        throw Error('未知窗口')
      return speech.speak(text, preview ?? store.readPronunciation(), preview !== undefined)
    })
    ipcMain.on('stop-speech', () => speech.stop())
    const shortcut = new QuickShortcut(
      globalShortcut,
      () => assistant.invokeShortcut(toggleQuick),
      store.readShortcut(),
      (key) => store.writeShortcut(key),
    )
    ipcMain.handle('daily-settings', ({ sender }) => {
      if (sender !== main.webContents) throw Error('未知窗口')
      return store.readDaily()
    })
    ipcMain.handle('ai-settings', ({ sender }) => {
      if (sender !== main.webContents) throw Error('只能在主窗口查看 AI 设置。')
      return store.aiInfo()
    })
    ipcMain.handle('shortcut', () => shortcut.status())
    ipcMain.handle(
      'save-settings',
      async (
        { sender },
        key?: string,
        voice?: Pronunciation,
        selection?: SelectionSettings,
        ai?: AISettings,
        language?: Language,
        dailyPrefs?: DailySettings,
        images?: ImageSettings,
      ) => {
        if (sender !== main.webContents) throw Error('只能在主窗口修改设置。')
        const prefs = voice === undefined ? undefined : validate((await speech.voices()).options, voice)
        const helper = selection === undefined ? undefined : validateSelection(selection)
        const current = shortcut.status()
        if (key === undefined || (key === current.accelerator && current.registered)) {
          store.savePreferences(undefined, prefs, helper, ai, language, dailyPrefs, images)
        } else
          shortcut.change(key, (next) =>
            store.savePreferences(next, prefs, helper, ai, language, dailyPrefs, images),
          )
        if (images)
          for (const win of BrowserWindow.getAllWindows())
            win.webContents.send('ui', 'image-settings')
        if (helper || language !== undefined) assistant.configure()
        if (language !== undefined) {
          updateMenu()
          card.setLanguage(language)
          for (const win of BrowserWindow.getAllWindows()) win.webContents.send('language', language)
        }
        return shortcut.status()
      },
    )
    ipcMain.on('window', (_, action, word) => {
      if (action === 'hide') quick.hide()
      if (action === 'quick') toggleQuick()
      if (action === 'translation' && typeof word === 'string' && word.trim() && word.length <= 5000) {
        quick.hide()
        present(main)
        main.webContents.send('ui', 'translate:' + word)
      }
      if (action === 'main') {
        quick.hide()
        present(main)
        if (typeof word === 'string' && word.trim() && word.length <= 160)
          main.webContents.send('ui', 'lookup:' + word)
      }
    })
    card = new DesktopCard(store, speech, testing, refreshWindows)
    function updateMenu() {
      const language = store.readLanguage()
      const t = (key: Message) => translate(language, key)
      const previous = Menu.getApplicationMenu()?.getMenuItemById('desktopCard')
      Menu.setApplicationMenu(
        Menu.buildFromTemplate([
          {
            label: app.name,
            submenu: [
              { role: 'about', label: t('关于 Lingora') },
              { type: 'separator' },
              {
                id: 'settings',
                label: t('设置…'),
                accelerator: 'CommandOrControl+,',
                click: () => {
                  quick.hide()
                  present(main)
                  main.webContents.send('ui', 'settings')
                },
              },
              { type: 'separator' },
              {
                id: 'desktopCard',
                type: 'checkbox',
                checked: previous?.checked ?? store.cardEnabled(),
                enabled: previous?.enabled ?? true,
                label: t('在桌面显示每日英语'),
                click: (item) => card.set(item, item.checked),
              },
              { type: 'separator' },
              { role: 'services', label: t('服务') },
              { type: 'separator' },
              { role: 'hide', label: t('隐藏 Lingora') },
              { role: 'hideOthers', label: t('隐藏其他') },
              { role: 'unhide', label: t('显示全部') },
              { type: 'separator' },
              { role: 'quit', label: t('退出 Lingora') },
            ],
          },
          { role: 'editMenu', label: t('编辑') },
          {
            label: t('学习数据'),
            submenu: [
              {
                label: t('在访达中显示数据目录'),
                click: () => {
                  void shell.openPath(dirname(file))
                },
              },
              {
                label: t('如何迁移到新电脑'),
                click: () => {
                  void dialog.showMessageBox(main, {
                    type: 'info',
                    title: t('迁移学习数据'),
                    message: t('将 ~/.lingora 文件夹复制到新电脑'),
                    detail:
                      language === 'en'
                        ? 'Quit Lingora on both Macs (⌘Q). Copy the entire ~/.lingora folder to your new home folder, keeping its name. Back up any existing data first. Replacing a folder does not merge records.\n\nReopen Lingora and sign in to Codex separately.'
                        : '先在两台电脑上完全退出语屿（⌘Q）。复制整个 ~/.lingora 文件夹到新电脑的个人目录，保留文件夹名称。若目标位置已有学习数据，请先备份，直接替换不会合并记录。\n\n打开语屿后即可继续学习。Codex 需要单独登录。',
                  })
                },
              },
            ],
          },
          {
            label: t('窗口'),
            submenu: [
              { label: t('主窗口'), accelerator: 'CommandOrControl+1', click: () => present(main) },
              { label: t('快捷查词'), accelerator: 'CommandOrControl+K', click: toggleQuick },
              { role: 'minimize', label: t('最小化') },
              { role: 'close', label: t('关闭窗口') },
            ],
          },
        ]),
      )
    }
    updateMenu()
    openWidget = (url) => {
      void store
        .saveWidgetLink(url)
        .then((saved) => {
          if (saved && !quitting) {
            card.updateDaily()
            refreshWindows()
          }
        })
        .catch(() => console.warn('Widget bookmark unavailable'))
    }
    widgetQueue.splice(0).forEach(openWidget)
    const daily = store.daily
    let published: typeof daily.state.edition
    daily.changed = () => {
      if (quitting) return
      const { edition, day } = daily.state
      if (edition?.day === day && edition !== published) {
        // Only the generated material, never the user's SQLite database, is visible to WidgetKit.
        const target = join(dirname(file), 'daily.json')
        const tmp = target + '.' + process.pid
        try {
          const token = store.widgetToken(edition.lessons[0])
          writeFileSync(tmp, JSON.stringify({ ...edition, token }), { mode: 0o600, flag: 'wx' })
          renameSync(tmp, target)
          published = edition
        } catch {
          console.warn('Daily widget snapshot unavailable')
        }
      }
      card.updateDaily()
      if (!main.isDestroyed()) main.webContents.send('ui', 'refresh')
    }
    const checkDate = () => void daily.refresh()
    ipcMain.on('change-daily', ({ sender }, part) => {
      if (sender === main.webContents && (part === 'word' || part === 'sentence' || part === 'today'))
        void daily.change(part)
    })
    ipcMain.on('retry-daily', ({ sender }) => {
      if (sender === main.webContents && daily.state.error) void daily.refresh(true)
    })
    const timer = setInterval(checkDate, 30000)
    const resume = async () => {
      await codexServer.resume()
      if (!quitting) checkDate()
    }
    powerMonitor.on('resume', resume)
    main.on('focus', checkDate)
    app.once('before-quit', () => {
      clearInterval(timer)
      powerMonitor.off('resume', resume)
      daily.stop()
    })
    checkDate()
    if (store.cardEnabled()) card.set(Menu.getApplicationMenu()!.getMenuItemById('desktopCard')!, true)
    const page = join(root, 'dist/index.html')
    await Promise.all([main.loadFile(page), quick.loadFile(page, { hash: 'quick' })])
    if (app.isPackaged || testing) {
      const stopChrome = listenChrome(profileDir, (text, passive) =>
        assistant.lookupChrome(text, passive),
      )
      app.once('before-quit', stopChrome)
    }
    if (!process.argv.includes('--chrome-selection')) present(main)
    app.on('activate', () => {
      if (!assistant.hasSelection()) present(main)
    })
    app.on('second-instance', (_, argv) => {
      if (!argv.includes('--chrome-selection')) present(main)
    })
  })
app.on('before-quit', () => {
  quitting = true
  codexServer.stop()
  speech.stop()
  assistant?.stop()
  card?.stop()
})
app.on('will-quit', () => {
  globalShortcut.unregisterAll()
  store?.close()
})
