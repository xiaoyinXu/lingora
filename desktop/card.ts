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
    private refreshWindows: () => void,
  ) {}

  updateDaily() {
    const pipe = this.child?.stdin
    if (!pipe?.writable) return
    const { day, edition, error, browsing, draws } = this.store.daily.state
    const item = edition?.lessons[0]
    const payload = {
      day: edition?.day ?? day,
      lessons: item ? [item] : [],
      failed: !!error,
      browsing,
      draws,
      stale: edition?.day !== day,
      savedWord: !!item && this.store.saved(item.word),
      savedSentence: !!item && this.store.saved(item.sentence),
    }
    pipe.write('daily ' + JSON.stringify(payload) + '\n')
  }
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
    item.enabled = false
    const child = spawn(executable, [this.store.readLanguage(), ...(this.testing ? ['--test'] : [])], {
      stdio: ['pipe', 'pipe', 'ignore'],
    })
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
    this.updateDaily()
    const lines = createInterface({ input: child.stdout })
    lines.on('line', (line) => {
      if (this.child !== child) return
      if (line === 'ready') {
        currentItem().enabled = true
        currentItem().checked = true
        this.store.setCardEnabled(true)
        return
      }
      if (line === 'next word' || line === 'next sentence' || line === 'today') {
        void this.store.daily.change(
          line === 'today' ? 'today' : line === 'next word' ? 'word' : 'sentence',
        )
        return
      }
      const bookmark = /^(save|remove) (word|sentence) (.{1,500})$/.exec(line)
      if (bookmark) {
        const [, action, part, text] = bookmark
        void this.store
          .bookmarkDaily(part === 'word' ? 'word' : 'sentence', text, action === 'save')
          .then(this.refreshWindows, () => {
            if (this.child === child && child.stdin.writable) child.stdin.write('bookmark-error\n')
          })
          .finally(() => this.updateDaily())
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
