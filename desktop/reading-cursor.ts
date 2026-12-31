import type { Flow } from './reading-layout.js'

type Mode = 'NORMAL' | 'VISUAL' | 'V-LINE'

// Keep the anchor and cursor as word indices, even for a whole-line selection.
// Resizing only changes which lines contain those two words.
export class ReadingCursor {
  anchor = -1
  focus = -1
  mode: Mode = 'NORMAL'
  prefix = ''
  private column?: number

  set(anchor = -1, focus = anchor, mode: Mode = 'NORMAL') {
    this.anchor = anchor
    this.focus = focus
    this.mode = mode
    this.prefix = ''
    this.column = undefined
  }

  range(flow: Flow): [number, number] {
    const start = Math.min(this.anchor, this.focus)
    const end = Math.max(this.anchor, this.focus)
    if (this.mode !== 'V-LINE') return [start, end]
    return [flow.lines[flow.tokens[start].line], flow.lineEnd(flow.tokens[end].line)]
  }

  // Return false for quiz shortcuts. A partial command consumes its own key,
  // but leaves the current translation visible until a motion actually runs.
  handle(key: string, flow: Flow): 'pending' | 'moved' | false {
    const prefix = this.prefix
    this.prefix = ''
    const active = this.focus >= 0
    if (!active && (key === 'b' || key === 'h' || /^[1-4]$/.test(key))) return false
    const last = flow.tokens.length - 1
    const at = active ? this.focus : (flow.sections[1] ?? 0)
    const line = flow.tokens[at].line
    if (prefix.endsWith('i')) {
      if (key === 's') {
        const [a, b] = flow.bounds(at)
        this.set(a, b, 'VISUAL')
      } else if (key === 'p') {
        const start = flow.sections.findLast((i) => i <= at)!
        const end = (flow.sections.find((i) => i > at) ?? last + 1) - 1
        this.set(start, end, 'VISUAL')
      } else if (key === 'w') this.set(at, at, 'VISUAL')
      else return 'pending'
      return 'moved'
    }
    if (key === 'i' && this.mode !== 'NORMAL') {
      this.prefix = 'i'
      return 'pending'
    }
    if (active && /^[0-9]$/.test(key) && (key !== '0' || prefix !== '') && !prefix.endsWith('g')) {
      this.prefix = (prefix + key).slice(0, 3)
      return 'pending'
    }
    if (key === 'g' && !prefix.endsWith('g')) {
      this.prefix = prefix + 'g'
      return 'pending'
    }
    if (key === 'v' || key === 'V') {
      const mode = key === 'v' ? 'VISUAL' : 'V-LINE'
      if (this.mode === mode) this.set(at)
      else this.set(active ? this.anchor : at, at, mode)
      return 'moved'
    }
    if (key === 'o' && this.mode !== 'NORMAL') {
      this.set(this.focus, this.anchor, this.mode)
      return 'moved'
    }

    const count = Number.parseInt(prefix, 10) || 1
    const clamp = (n: number) => Math.max(0, Math.min(last, n))
    let next = at
    let column: number | undefined
    switch (key) {
      case 'h':
      case 'b':
        next = clamp(at - count)
        break
      case 'l':
      case 'w':
      case 'e':
        next = clamp(at + count)
        break
      case 'j':
      case 'k': {
        const row = Math.max(
          0,
          Math.min(flow.lines.length - 1, (active ? line : 0) + (key === 'j' ? count : -count)),
        )
        column = this.column ?? flow.tokens[at].column
        next = flow.atColumn(row, column)
        break
      }
      case '0':
      case '^':
        next = flow.lines[line]
        break
      case '$':
        next = flow.lineEnd(Math.min(flow.lines.length - 1, line + count - 1))
        column = Infinity
        break
      case 'g':
      case 'G':
        next = /^[1-9]/.test(prefix)
          ? flow.lines[Math.min(count, flow.lines.length) - 1]
          : key === 'g'
            ? 0
            : flow.lines.at(-1)!
        break
      case '}':
      case '{':
        for (let i = 0; i < count; i++) {
          next =
            key === '}'
              ? (flow.sections.find((n) => n > next) ?? last)
              : (flow.sections.findLast((n) => n < next) ?? 0)
        }
        break
      case ')':
      case '(':
        for (let i = 0; i < count; i++) {
          const [a, b] = flow.bounds(next)
          next = key === ')' ? clamp(b + 1) : a === next ? flow.bounds(clamp(a - 1))[0] : a
        }
        break
      default:
        return false
    }
    this.set(this.mode === 'NORMAL' ? next : this.anchor, next, this.mode)
    this.column = column
    return 'moved'
  }
}
