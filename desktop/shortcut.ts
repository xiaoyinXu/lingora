export const defaultKey = 'Alt+Space'
export type Shortcut = { accelerator: string; registered: boolean }

const symbols: Record<string, string> = { Control: '⌃', Alt: '⌥', Shift: '⇧', Command: '⌘' }
export function displayKey(value: string) {
  const keys = value.split('+')
  const last = keys.pop()
  return keys.map((k) => symbols[k]).join('') + ' ' + last
}
export function validKey(value: unknown): value is string {
  // Only accept canonical accelerators. Reserve single Command chords for macOS and app menus.
  return (
    typeof value === 'string' &&
    /^(?=Control\+|Alt\+|Shift\+Command\+)(Control\+)?(Alt\+)?(Shift\+)?(Command\+)?([A-Z0-9]|Space)$/.test(
      value,
    ) &&
    !['Shift+Command+Z', 'Alt+Command+H'].includes(value)
  )
}

type Registry = {
  register: (accelerator: string, callback: () => void) => boolean
  unregister: (accelerator: string) => void
}
export class QuickShortcut {
  private accelerator: string
  private registered = false
  constructor(
    private registry: Registry,
    private open: () => void,
    stored: string | undefined,
    private persist: (key: string) => void,
  ) {
    this.accelerator = stored === '' || validKey(stored) ? stored : defaultKey
    if (this.accelerator) this.registered = this.register(this.accelerator)
  }
  status(): Shortcut {
    return { accelerator: this.accelerator, registered: this.registered }
  }
  private register(key: string) {
    try {
      return this.registry.register(key, this.open)
    } catch {
      return false
    }
  }
  change(next: string, persist = this.persist) {
    if (next !== '' && !validKey(next)) throw Error('请选择其他组合键，请包含 ⌥、⌃ 或 ⇧⌘。')
    if (next === this.accelerator && this.registered) return this.status()
    // Acquire the new shortcut before releasing the previous working one.
    if (next && !this.register(next)) throw Error('该快捷键已被占用或系统不支持，原设置未改变。')
    try {
      persist(next)
    } catch {
      if (next) this.registry.unregister(next)
      throw Error('无法保存设置，原设置未改变。')
    }
    if (this.registered) this.registry.unregister(this.accelerator)
    this.accelerator = next
    this.registered = !!next
    return this.status()
  }
}
