import { app, BrowserWindow, ipcMain, screen, shell, systemPreferences } from 'electron'
import { createRequire } from 'node:module'
import { join } from 'node:path'
import {
  classify,
  excluded,
  panelBounds,
  type Point,
  type SelectionPayload,
  type Target,
} from './selection.js'
import type { Store } from './store.js'

type Gesture = Point & Target & { kind: 'gesture' | 'hotkey' | 'service'; text?: string; pid: number }
type Native = {
  configure(enabled: boolean, watch: boolean, test?: boolean, chinese?: boolean): void
  front(): string
  poll(): string | null
  selected(pid: number, x: number, y: number): void
  testService(text: string): string
}
type NativeEvent = Gesture | { kind: 'dismiss' } | { kind: 'result'; text: string }

export class SelectionAssistant {
  private native?: Native
  private panel: BrowserWindow
  private position: Point = { x: 0, y: 0 }
  private serial = 0
  private active?: SelectionPayload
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
      resizable: false,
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
    this.panel.on('blur', () => this.dismiss())
    this.panel.on('close', (event) => {
      if (!this.stopping) {
        event.preventDefault()
        this.dismiss()
      }
    })
    this.panel.webContents.on('before-input-event', (_, e) => {
      if (e.key === 'Escape') this.dismiss()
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
    ipcMain.on('selection-panel', ({ sender }, action: string, id: number, height?: number) => {
      if (sender !== this.panel.webContents) return
      if (action === 'ready') {
        this.ready = true
        this.publish()
        return
      }
      if (!this.active || this.active.id !== id) return
      if (action === 'resize' && height && Number.isFinite(height)) {
        this.panel.setBounds(
          panelBounds(this.position, screen.getDisplayNearestPoint(this.position).workArea, height),
        )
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
    })
    // Only active in the isolated offscreen test profile, never connected to system selections.
    if (testing)
      ipcMain.on('lingora-example', (_event, example: Gesture) => {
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
        if (event.kind === 'dismiss') this.dismiss()
        else if (event.kind === 'result') {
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
  invokeShortcut(fallback: () => void) {
    if (this.active) {
      this.dismiss()
      return
    }
    if (
      this.testing ||
      !this.native ||
      !this.prefs.enabled ||
      this.prefs.mode !== 'shortcut' ||
      !this.trusted()
    ) {
      fallback()
      return
    }
    this.receive(JSON.parse(this.native.front()), fallback)
  }
  private receive(event: Gesture, fallback?: () => void) {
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
  private show(raw: string, event: Gesture) {
    const selection = classify(raw)
    if (!selection) {
      this.fallback?.()
      return
    }
    const { text, kind } = selection
    const auto = kind === 'word' && (this.prefs.mode !== 'toolbar' || event.kind !== 'gesture')
    const entry = auto ? this.store.peek(text) : undefined
    this.position = { x: event.x, y: event.y }
    this.active = {
      ...selection,
      id: ++this.serial,
      auto,
      entry,
      readAloud: this.prefs.readAloud,
      saved: this.store.saved(text),
    }
    this.publish()
  }
  private publish() {
    if (this.ready && this.active) this.panel.webContents.send('selection', this.active)
  }
  dismiss() {
    clearTimeout(this.timer)
    this.pending = undefined
    this.fallback = undefined
    if (this.active && !this.panel.isDestroyed()) {
      this.panel.hide()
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
