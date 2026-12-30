import { app, BrowserWindow, clipboard, ipcMain, screen, shell, systemPreferences } from 'electron'
import { createRequire } from 'node:module'
import { join } from 'node:path'
import {
  classify,
  excluded,
  panelBounds,
  resizeBounds,
  minPanel,
  readingWidth,
  edges,
  type PanelSize,
  type ResizeEdge,
  shortcutReadsSelection,
  shouldTranslate,
  type SelectionTrigger,
  type Point,
  type SelectionPayload,
  type Target,
} from './selection.js'
import type { Store } from './store.js'

type Gesture = Point & Target & { kind: SelectionTrigger; text?: string; pid: number }
type Native = {
  configure(enabled: boolean, watch: boolean, test?: boolean, chinese?: boolean): void
  front(): string
  poll(): string | null
  selected(pid: number, x: number, y: number): void
  testService(text: string): string
}
type PanelEvent = Gesture | { kind: 'dismiss' } | { kind: 'scroll' }
type NativeEvent = PanelEvent | { kind: 'result'; text: string }

export class SelectionAssistant {
  private native?: Native
  private panel: BrowserWindow
  pickingImage = false
  private pinned = false
  private keepOnScroll = false
  private nativeResize = false
  private moved?: Point
  private position: Point = { x: 0, y: 0 }
  private serial = 0
  private active?: SelectionPayload
  private trigger?: SelectionTrigger
  private pending?: Gesture
  private timer?: NodeJS.Timeout
  private polling?: NodeJS.Timeout
  private permissionTimer?: NodeJS.Timeout
  private watching = false
  private ready = false
  private prefs
  private fallback?: () => void
  constructor(
    private main: BrowserWindow,
    private store: Store,
    private testing: boolean,
  ) {
    this.prefs = store.readSelection()
    try {
      this.native = createRequire(import.meta.url)('./selection.node') as Native
    } catch (e) {
      console.error('Could not load macOS selection module', e)
    }
    this.panel = new BrowserWindow({
      width: 392,
      height: 72,
      show: false,
      frame: false,
      transparent: true,
      type: 'panel',
      // showInactive only covers the initial reveal. A speaker click must
      // reach Chromium without making the panel the macOS key window.
      focusable: false,
      acceptFirstMouse: true,
      resizable: true,
      minWidth: minPanel.width,
      minHeight: 58,
      maximizable: false,
      fullscreenable: false,
      skipTaskbar: true,
      alwaysOnTop: true,
      hasShadow: false,
      webPreferences: {
        preload: join(app.getAppPath(), 'build/preload.cjs'),
        nodeIntegration: false,
        contextIsolation: true,
        sandbox: true,
        offscreen: testing,
        backgroundThrottling: false,
      },
    })
    this.panel.setVisibleOnAllWorkspaces(true, {
      visibleOnFullScreen: true,
      skipTransformProcessType: true,
    })
    this.panel.webContents.setWindowOpenHandler(() => ({ action: 'deny' }))
    this.panel.webContents.on('will-navigate', (e) => e.preventDefault())
    this.panel.on('blur', () => this.dismissPassive())
    // Chromium's async clipboard requires a focused document. Keep the
    // write-only fallback scoped to a visible selection and its own renderer.
    ipcMain.handle('selection-copy', ({ sender }, text: string) => {
      if (sender !== this.panel.webContents || !this.active || (!testing && !this.panel.isVisible()))
        throw Error('未知窗口')
      if (typeof text !== 'string' || !text || text.length > 20000) throw Error('请检查输入长度。')
      if (!testing) clipboard.writeText(text)
    })
    // macOS can claim the outside border before Chromium receives a pointer event.
    // Only user-driven resizing emits will-resize. Auto layout must never be saved.
    this.panel.on('will-resize', () => {
      if (!this.active || this.nativeResize) return
      this.nativeResize = true
      this.panel.webContents.send('selection-manual', this.active.id)
    })
    this.panel.on('resized', () => {
      if (!this.active || !this.nativeResize) return
      this.nativeResize = false
      const current = this.panel.getBounds()
      const area=screen.getDisplayMatching(current).workArea
      const next=panelBounds(current,area,Math.max(minPanel.height,current.height),current.width,true,true)
      this.moved=next
      this.panel.setBounds(next)
      this.store.writePanelSize(next)
    })
    this.panel.on('close', (event) => {
      if (!this.stopping) {
        event.preventDefault()
        this.dismiss()
      }
    })
    ipcMain.handle('selection-info', ({ sender }, open: boolean) => {
      if (sender !== main.webContents) throw Error('未知窗口')
      if (open && !testing) {
        systemPreferences.isTrustedAccessibilityClient(true)
        void shell.openExternal(
          'x-apple.systempreferences:com.apple.preference.security?Privacy_Accessibility',
        )
      }
      this.refreshPermission()
      return { prefs: this.prefs, trusted: this.trusted(), available: !!this.native }
    })
    ipcMain.on('selection-move', ({ sender }, id: number, x: number, y: number) => {
      if (sender !== this.panel.webContents || !this.active || this.active.id !== id) return
      if (!Number.isSafeInteger(x) || !Number.isSafeInteger(y)) return
      const { width, height } = this.panel.getBounds()
      const area = screen.getDisplayMatching({ x, y, width, height }).workArea
      this.moved = panelBounds({ x, y }, area, height, width, true, true)
      this.panel.setPosition(this.moved.x, this.moved.y)
    })
    ipcMain.on(
      'selection-resize',
      ({ sender }, id: number, edge: ResizeEdge, size: PanelSize, finish: boolean) => {
        if (sender !== this.panel.webContents || !this.active || this.active.id !== id) return
        if (
          !edges.includes(edge) ||
          !Number.isSafeInteger(size?.width) ||
          !Number.isSafeInteger(size?.height)
        )
          return
        const current = this.panel.getBounds()
        const area = screen.getDisplayMatching(current).workArea
        const next = resizeBounds(current, area, edge, size)
        this.moved = next
        this.panel.setBounds(next)
        if (finish === true) this.store.writePanelSize(next)
      },
    )
    ipcMain.on(
      'selection-panel',
      ({ sender }, action: string, id: number, height?: number, width = 392) => {
        if (sender !== this.panel.webContents) return
        if (action === 'ready') {
          this.ready = true
          this.publish()
          return
        }
        if (!this.active || this.active.id !== id) return
        if (action === 'input' || action === 'passive') {
          const input = action === 'input'
          this.panel.setFocusable(input)
          if (input && !testing) this.panel.focus()
          return
        }
        if (action === 'resize' && this.nativeResize) return
        if (action === 'pin' || action === 'unpin') this.pinned = action === 'pin'
        if (action === 'keep-on-scroll' || action === 'dismiss-on-scroll')
          this.keepOnScroll = action === 'keep-on-scroll'
        if (action === 'reset') this.store.writePanelSize()
        const manual = action === 'reader' || action === 'saved'
        if (manual) {
          const size = action === 'reader' ? { width: readingWidth, height: 590 } : this.store.readPanelSize()
          if (!size) return
          width = size.width
          height = size.height
        }
        if (
          (action === 'resize' || manual) &&
          height &&
          Number.isFinite(height) &&
          Number.isFinite(width)
        ) {
          const display = this.moved
            ? screen.getDisplayMatching(this.panel.getBounds())
            : screen.getDisplayNearestPoint(this.position)
          const bounds = panelBounds(
            this.moved ?? this.position,
            display.workArea,
            height,
            width,
            !!this.moved,
            manual,
          )
          if (this.moved) this.moved = bounds
          this.panel.setBounds(bounds)
          if (!testing && !this.panel.isVisible()) this.panel.showInactive()
        }
        if (action === 'close') this.dismiss()
        if (action === 'detail') {
          const { text, kind } = this.active
          this.dismiss()
          if (!testing) {
            main.show()
            main.focus()
          }
          main.webContents.send('ui', (kind === 'word' ? 'lookup:' : 'translate:') + text)
        }
      },
    )
    // Only active in the isolated offscreen test profile, never connected to system selections.
    if (testing)
      ipcMain.on('lingora-example', (_event, example: PanelEvent) => {
        if (example.kind === 'service') {
          if (!this.native) throw Error('Missing macOS service')
          const value = this.native.testService(example.text || '')
          if (!value) return
          example.text = JSON.parse(value).text
        }
        this.receive(example)
      })
    this.configure()
    this.permissionTimer = setInterval(() => this.refreshPermission(), 3000)
    void this.panel.loadFile(join(app.getAppPath(), 'dist/index.html'), { hash: 'selection' })
  }
  hasSelection() {
    return !!this.active
  }
  private stopping = false
  isPanel(content: Electron.WebContents) {
    return this.panel.webContents === content
  }
  private trusted() {
    return systemPreferences.isTrustedAccessibilityClient(false)
  }
  private shouldWatch() {
    return (
      !this.testing &&
      this.prefs.enabled &&
      ['smart', 'toolbar'].includes(this.prefs.mode) &&
      this.trusted()
    )
  }
  private refreshPermission() {
    if (this.watching !== this.shouldWatch()) this.configure()
  }
  configure() {
    this.dismiss()
    this.prefs = this.store.readSelection()
    this.watching = this.shouldWatch()
    clearInterval(this.polling)
    this.native?.configure(
      this.prefs.enabled,
      this.watching,
      this.testing,
      this.store.readLanguage() === 'zh-CN',
    )
    if (this.prefs.enabled && this.native && !this.testing) {
      this.polling = setInterval(() => {
        const value = this.native?.poll()
        if (!value) return
        const event: NativeEvent = JSON.parse(value)
        if (event.kind === 'result') {
          const previous = this.pending
          if (!previous) return
          this.pending = undefined
          if (event.text) this.show(event.text, previous)
          else this.fallback?.()
          this.fallback = undefined
        } else this.receive(event)
      }, 65)
    }
  }
  lookupChrome(text: string, passive: boolean) {
    const source = { name: 'Google Chrome', bundle: 'com.google.Chrome' }
    if (!this.prefs.enabled || excluded(source, this.prefs)) return false
    if (passive) {
      if (this.pinned) return true
      if (!['smart', 'toolbar'].includes(this.prefs.mode)) return false
      if (!this.testing && this.native && JSON.parse(this.native.front()).bundle !== source.bundle)
        return false
      // Both Chrome and Accessibility may report the same mouse-up.
      if (this.active?.text === text || (this.active && this.trigger !== 'gesture')) return true
      this.native?.poll()
      this.receive({ ...source, ...screen.getCursorScreenPoint(), kind: 'gesture', text, pid: 0 })
      return true
    }
    this.dismiss()
    // The native monitor may still have the right mouse-down queued.
    this.native?.poll()
    this.show(text, { ...screen.getCursorScreenPoint(), kind: 'service' })
    return !!this.active
  }
  invokeShortcut(fallback: () => void) {
    if (this.pinned) return fallback()
    // Re-read the selection before sending it. Keyboard navigation may have
    // changed it since the passive toolbar appeared.
    if (
      this.active &&
      this.trigger === 'gesture' &&
      shouldTranslate(this.prefs, 'hotkey', this.active.kind)
    ) {
      this.dismiss()
    } else if (this.active) {
      if (this.active.kind === 'word' && !this.active.auto) {
        this.show(this.active.text, { ...this.position, kind: 'hotkey' })
        return
      }
      this.dismiss()
      return
    }
    if (this.testing || !this.native || !shortcutReadsSelection(this.prefs) || !this.trusted()) {
      fallback()
      return
    }
    this.receive(JSON.parse(this.native.front()), fallback)
  }
  private receive(event: PanelEvent, fallback?: () => void) {
    if (event.kind === 'scroll' && this.keepOnScroll) return
    if (event.kind === 'scroll' || event.kind === 'dismiss') return this.dismissPassive()
    if (this.pinned && event.kind === 'gesture') return
    this.dismiss()
    if (
      !this.prefs.enabled ||
      excluded(event, this.prefs) ||
      (event.kind !== 'service' && event.pid === process.pid)
    ) {
      fallback?.()
      return
    }
    if (event.kind === 'gesture' && !['smart', 'toolbar'].includes(this.prefs.mode)) return
    this.fallback = fallback
    const run = () => {
      if (event.text !== undefined) this.show(event.text, event)
      else if (!this.testing) {
        this.pending = event
        this.native?.selected(event.pid, event.x, event.y)
        this.timer = setTimeout(() => {
          if (this.pending === event) {
            this.pending = undefined
            this.fallback?.()
            this.fallback = undefined
          }
        }, 1600)
      }
    }
    if (event.kind === 'gesture') this.timer = setTimeout(run, this.prefs.delay)
    else run()
  }
  private show(raw: string, event: Point & Pick<Gesture, 'kind'>) {
    const selection = classify(raw)
    if (!selection) {
      this.fallback?.()
      return
    }
    const { text, kind } = selection
    const auto = kind === 'word' && (this.prefs.mode !== 'toolbar' || event.kind !== 'gesture')
    const entry = auto ? this.store.peek(text) : undefined
    this.moved = undefined
    this.position = { x: event.x, y: event.y }
    this.trigger = event.kind
    this.active = {
      ...selection,
      hasSize: !!this.store.readPanelSize(),
      readingWidth: Math.min(
        readingWidth,
        screen.getDisplayNearestPoint(this.position).workArea.width - 16,
      ),
      id: ++this.serial,
      auto,
      preview: auto && event.kind === 'gesture',
      autoTranslate: shouldTranslate(this.prefs, event.kind, kind),
      entry,
      readAloud: this.prefs.readAloud,
      saved: this.store.saved(text),
    }
    // Protect automatic translation before the renderer has mounted.
    this.keepOnScroll = this.active.autoTranslate
    this.publish()
  }
  private publish() {
    if (this.ready && this.active) this.panel.webContents.send('selection', this.active)
  }
  dismissPassive() {
    if (!this.pinned && !this.pickingImage) this.dismiss()
  }
  dismiss() {
    this.keepOnScroll = false
    this.nativeResize = false
    this.pinned = false
    clearTimeout(this.timer)
    this.pending = undefined
    this.fallback = undefined
    if (this.active && !this.panel.isDestroyed()) {
      this.panel.hide()
      this.panel.setFocusable(false)
      this.panel.webContents.send('selection', null)
    }
    this.active = undefined
  }
  stop() {
    this.stopping = true
    this.dismiss()
    clearInterval(this.polling)
    clearInterval(this.permissionTimer)
    this.native?.configure(false, false)
  }
}
