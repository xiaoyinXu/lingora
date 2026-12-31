// Keep a logical selection across wraps and resizes. Coordinates refer to cells,
// never bytes. The selectable English source is validated as printable ASCII.
export type Span = {
  text: string
  color: string
  fill?: string
  strong?: boolean
  index?: number
  choice?: number
}
export type Row = Span[]
export type Token = { word: string; sentence: number; line: number; column: number }
export const cell = (text: string, color: string, strong = false, fill?: string): Span => ({
  text,
  color,
  strong,
  fill,
})
export const width = (line: Row) => line.reduce((n, c) => n + c.text.length, 0)
export const pad = (n: number) => cell(' '.repeat(Math.max(0, n)), '#ffffff')
export const number = (n: number) => String(n).padStart(2, '0')

export class Flow {
  tokens: Token[] = []
  sentence = 0
  sections: number[] = []
  // Track lines in reading order before merging the passage and question columns.
  lines: number[] = []
  wrap(
    text: string,
    size: number,
    color: string,
    opts: { strong?: boolean; prefix?: Row; choice?: number } = {},
  ) {
    this.sections.push(this.tokens.length)
    this.lines.push(this.tokens.length)
    const rows: Row[] = []
    const prefix = opts.prefix ?? []
    const indent = width(prefix)
    let row: Row = [...prefix]
    for (const word of text.trim().split(/\s+/)) {
      if (width(row) > indent && width(row) + word.length + 1 > size) {
        rows.push(row)
        this.lines.push(this.tokens.length)
        row = [pad(indent)]
      }
      if (width(row) > indent) row.push(pad(1))
      const index =
        this.tokens.push({
          word,
          sentence: this.sentence,
          line: this.lines.length - 1,
          column: width(row) - indent,
        }) - 1
      row.push({ ...cell(word, word === '___' ? '#ffca77' : color, opts.strong), index })
      if (/[.!?]["']?$/.test(word)) this.sentence++
    }
    rows.push(row)
    this.sentence++
    if (opts.choice !== undefined)
      for (const line of rows) for (const part of line) part.choice = opts.choice
    return rows
  }
  section(index: number, back: boolean) {
    if (back) return this.sections.findLast((start) => start < index) ?? this.sections.at(-1)!
    return this.sections.find((start) => start > index) ?? 0
  }
  lineEnd(line: number) {
    return (this.lines[line + 1] ?? this.tokens.length) - 1
  }
  atColumn(line: number, column: number) {
    let index = this.lines[line]
    while (index < this.lineEnd(line) && this.tokens[index + 1].column <= column) index++
    return index
  }
  bounds(index: number) {
    const sentence = this.tokens[index].sentence
    let a = index,
      b = index
    while (this.tokens[a - 1]?.sentence === sentence) a--
    while (this.tokens[b + 1]?.sentence === sentence) b++
    return [a, b]
  }
  selected(a: number, b: number) {
    const text = this.tokens
      .slice(Math.min(a, b), Math.max(a, b) + 1)
      .map((t) => t.word)
      .join(' ')
    return a === b ? text.replace(/^[^A-Za-z0-9_]+|[^A-Za-z0-9_]+$/g, '') : text
  }
}

// The translation panel contains CJK characters. Keep its rows out of the
// English hit map, and reserve two cells for full-width glyphs.
export function splitGloss(text: string, limit: number) {
  let line = '',
    cols = 0
  const result: string[] = []
  for (const char of text.replace(/[\u0000-\u001f\u007f-\u009f]+/g, ' ')) {
    const n = char.codePointAt(0)! >= 0x2e80 ? 2 : 1
    if (cols + n > limit) {
      result.push(line)
      line = ''
      cols = 0
    }
    line += char
    cols += n
  }
  result.push(line)
  return result
}
