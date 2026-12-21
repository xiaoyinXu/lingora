import { translate, type Language } from './language.js'
import { app, dialog, Menu, type MenuItem } from 'electron'
import { type ChildProcess, spawn } from 'node:child_process'
import { createInterface } from 'node:readline'
import type { MacSpeech } from './speech.js'
import { join } from 'node:path'
import type { Store } from './store.js'

export class DesktopCard {
  private child?: ChildProcess
  private reading?: string
  constructor(
    private store: Store,
    private speech: MacSpeech,
    private testing: boolean,
  ) {}

  setLanguage(language: Language) {
    const pipe = this.child?.stdin
    if (pipe?.writable) pipe.write('language ' + language + '\n')
  }
  stop() {
    const child = this.child
    this.child = undefined
    if (this.reading) this.speech.stop()
    this.reading = undefined
    child?.stdin?.end()
  }

  set(item: MenuItem, enabled: boolean) {
    if (!enabled) {
      this.stop()
      this.store.setCardEnabled(false)
      item.checked = false
      return
    }
    if (this.child) return
    const executable = app.isPackaged
      ? join(process.resourcesPath, '..', 'Helpers', 'LingoraCard')
      : join(app.getAppPath(), 'out', 'LingoraCard')
    const json = app.isPackaged
      ? join(
          process.resourcesPath,
          '..',
          'PlugIns',
          'LingoraDaily.appex',
          'Contents',
          'Resources',
          'daily.json',
        )
      : join(app.getAppPath(), 'src', 'daily.json')
    item.enabled = false
    const child = spawn(
      executable,
      [json, this.store.readLanguage(), ...(this.testing ? ['--test'] : [])],
      {
        stdio: ['pipe', 'pipe', 'ignore'],
      },
    )
    this.child = child
    const currentItem = () => Menu.getApplicationMenu()?.getMenuItemById('desktopCard') ?? item
    const fail = () => {
      if (this.child !== child) return
      this.stop()
      currentItem().checked = false
      currentItem().enabled = true
      this.store.setCardEnabled(false)
      const language = this.store.readLanguage()
      const message = translate(
        language,
        '请检查桌面卡片组件是否已构建。开发模式下请先运行 pnpm run build:card。',
      )
      if (!this.testing) dialog.showErrorBox(translate(language, '桌面卡片启动失败'), message)
      else console.error(message)
    }
    child.once('error', fail)
    child.once('exit', fail)
    child.stdin.on('error', fail)
    const lines = createInterface({ input: child.stdout })
    lines.on('line', (line) => {
      if (this.child !== child) return
      if (line === 'ready') {
        currentItem().enabled = true
        currentItem().checked = true
        this.store.setCardEnabled(true)
        return
      }
      if (line === 'stop ' + this.reading && this.reading) {
        this.reading = undefined
        this.speech.stop()
        return
      }
      const request = /^speak (\d+) (.{1,500})$/.exec(line)
      if (!request) return
      const [, id, text] = request
      this.reading = id
      const finish = (status: 'done' | 'error') => {
        if (this.child !== child || this.reading !== id) return
        this.reading = undefined
        if (child.stdin.writable) child.stdin.write(status + ' ' + id + '\n')
      }
      void this.speech.speak(text, this.store.readPronunciation()).then(
        () => finish('done'),
        () => finish('error'),
      )
    })
  }
}
