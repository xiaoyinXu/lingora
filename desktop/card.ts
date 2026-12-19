import { app, dialog, type MenuItem } from 'electron'
import { type ChildProcess, spawn } from 'node:child_process'
import { join } from 'node:path'
import type { Store } from './store.js'

export class DesktopCard {
  private child?: ChildProcess
  constructor(
    private store: Store,
    private testing: boolean,
  ) {}

  stop() {
    const child = this.child
    this.child = undefined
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
    const child = spawn(executable, [json, ...(this.testing ? ['--test'] : [])], {
      stdio: ['pipe', 'pipe', 'ignore'],
    })
    this.child = child
    const fail = () => {
      if (this.child !== child) return
      this.stop()
      item.checked = false
      item.enabled = true
      this.store.setCardEnabled(false)
      const message = '请检查桌面卡片组件是否已构建。开发模式下请先运行 pnpm run build:card。'
      if (!this.testing) dialog.showErrorBox('桌面卡片启动失败', message)
      else console.error(message)
    }
    child.once('error', fail)
    child.once('exit', fail)
    child.stdout.once('data', (data) => {
      if (this.child !== child) return
      if (data.toString().trim() !== 'ready') return fail()
      item.enabled = true
      item.checked = true
      this.store.setCardEnabled(true)
    })
  }
}
