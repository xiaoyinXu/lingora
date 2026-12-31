import { createCliRenderer, TextRenderable, StyledText, fg, bg, bold } from '@opentui/core'
import { homedir } from 'node:os'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { bands, shuffle } from './quiz.js'
import { library, groupFor, readingPlan, validReading, type Reading } from './readings.js'
import { Flow, cell as c, width, pad, number, splitGloss, type Row } from './reading-layout.js'
import { ReadingCursor } from './reading-cursor.js'
import { requestQuiz } from './quiz-service.js'
import { study, parseStudy } from './reading-service.js'
import { codexServer } from './ai.js'
import { Store } from './store.js'
import { learningFile } from './paths.js'
import { MacSpeech } from './speech.js'

const count = Number(process.argv[2])
const offline = process.argv.includes('--offline')
const home = homedir()
const store = new Store(
  learningFile(home, join(home, 'Library/Application Support/Lingora')),
  fileURLToPath(new URL('../resources/dictionary.db', import.meta.url)),
)
const speech = new MacSpeech()
const lifetime = new AbortController()
const plan = readingPlan(count)
const ids = plan.map((r) => library.findIndex((l) => r.title === l.title))
const generated = new Set<number>()
const meanings = new Map<string, string>()
const results: { answer: string; correct: boolean; skip: boolean; band: number }[] = []
let pending: AbortController | undefined
let current = 0,
  picked = -1,
  hint = false,
  done = false,
  graded = false,
  scroll = 0
const cursor = new ReadingCursor()
let questionStart = 0,
  dragging = false,
  showFocus = false
let revealAnswer = false
let command: string | undefined
let commandMessage = ''
let flow = new Flow(),
  screen: Row[] = [],
  viewport = 0
let status = '',
  gloss = '',
  source = '',
  glossOffset = 0
const letters = 'ABCD'
const article = () => plan[Math.floor(current / 2)]
const exercise = () => article().questions[current % 2]
const options = () => shuffle([...groupFor(exercise().answer).words])
let choices = options()
const selected = () => (cursor.focus < 0 ? '' : flow.selected(...cursor.range(flow)))

function send(line: string, signal: AbortSignal) {
  const request = parseStudy(line)
  if (!request || offline) throw Error('Not available')
  return requestQuiz<{ readings?: Record<number, Reading>; translation?: string }>(
    join(home, '.lingora'),
    line,
    signal,
    async () => {
      codexServer.start()
      return study(request, store.readAI(), signal)
    },
    JSON.parse,
  )
}

async function refresh() {
  if (offline || plan.length < 2) return
  const { readings } = await send('read ' + ids.slice(1).join(' '), lifetime.signal)
  // Never replace a passage once the learner has opened it.
  for (let i = Math.floor(current / 2) + 1; i < plan.length; i++) {
    const r = readings?.[ids[i]]
    if (!r || !Array.isArray(r.questions) || r.questions.length !== 2) continue
    const base = library[ids[i]]
    if (!r.questions.every((q, j) => groupFor(base.questions[j].answer).words.includes(q?.answer)))
      continue
    if (
      !validReading(
        r,
        r.questions.map((q) => q.answer),
      )
    )
      continue
    const questions = plan[i].questions.map(
      (old) => r.questions[base.questions.findIndex((q) => q.answer === old.answer)],
    )
    plan[i] = { ...r, genre: base.genre, questions }
    generated.add(i)
  }
}
function clearGloss() {
  pending?.abort()
  speech.stop()
  gloss = status = source = ''
  glossOffset = 0
}
function reset() {
  clearGloss()
  cursor.set()
}
function select(a: number, b = a) {
  cursor.set(a, b)
  clearGloss()
  showFocus = true
  paint()
}
async function lookup(save: boolean) {
  const text = selected()
  if (!text || pending) return
  const word = !text.includes(' ')
  const front = word ? text.toLowerCase() : text
  const job = (pending = new AbortController())
  try {
    if (text === '___') {
      status = 'Select a word or sentence.'
      return
    }
    if (save && store.saved(front)) {
      status = 'Already saved in Vocabulary.'
      return true
    }
    const local = word ? store.peek(front) : undefined
    let back = local?.translation || meanings.get(text)
    if (!back) {
      if (offline) {
        status = word
          ? 'Word unavailable offline.'
          : 'Sentence translation requires Codex. Restart without --offline.'
        return
      }
      status = 'Translating with Codex ...'
      paint()
      const { translation } = await send('zh ' + text, job.signal)
      if (job.signal.aborted) return
      if (
        typeof translation !== 'string' ||
        !/[\u4e00-\u9fff]/.test(translation) ||
        translation.split('___').length !== text.split('___').length
      )
        throw Error()
      back = translation
      meanings.set(text, back)
    }
    if (save) {
      await store.run({ op: 'save', item: { front, back, kind: word ? 'word' : 'sentence' } })
      if (!job.signal.aborted) status = 'Saved to Vocabulary.'
      return !job.signal.aborted
    } else {
      source = local?.translation ? 'ECDICT' : 'CODEX'
      gloss = back.replaceAll('\\n', ' ')
      status = ''
      glossOffset = 0
    }
  } catch {
    if (!job.signal.aborted)
      status = save
        ? 'Unable to save. Check the connection and try again.'
        : 'Translation unavailable. Check Codex login and try again.'
  } finally {
    if (pending === job) pending = undefined
    if (!job.signal.aborted) {
      showFocus = true
      paint()
    }
  }
}
function choose(i: number) {
  if (graded || done) return
  reset()
  revealAnswer = true
  picked = i
  paint()
}
function advance() {
  if (done) {
    renderer.destroy()
    return
  }
  if (cursor.focus >= 0) {
    if (gloss) {
      gloss = status = ''
      paint()
    } else void lookup(false)
    return
  }
  if (!graded) {
    const answer = exercise().answer
    results.push({
      answer,
      correct: choices[picked] === answer,
      skip: picked === -1,
      band: groupFor(answer).band,
    })
    revealAnswer = true
    graded = true
    hint = true
  } else {
    current++
    done = current === count
    graded = hint = false
    if (current % 2 === 0 || done) scroll = 0
    picked = -1
    if (!done) choices = options()
  }
  reset()
  paint()
}

const mint = '#72e1c2',
  gold = '#f5c47b',
  ink = '#e6eef6',
  text = '#c6d3e1',
  muted = '#8b9eb5',
  blue = '#9bb7ff',
  dim = '#40526a',
  base = '#101722',
  tile = '#213047'
const line = (n: number) => c('─'.repeat(Math.max(0, n)), dim)
const score = () => results.filter((r) => r.correct).length
function summary(w: number): Row[] {
  const rows: Row[] = [
    [],
    [c('ROUND COMPLETE', mint, true)],
    [],
    [
      c(score() + ' of ' + count + ' correct', ink, true),
      c('   /   ' + results.filter((r) => r.skip).length + ' skipped', muted),
    ],
    [],
  ]
  bands.forEach((band, i) => {
    const list = results.filter((r) => r.band === i)
    if (list.length)
      rows.push([
        c(band.padEnd(9), muted),
        ...list.map((r) => c(r.correct ? '■ ' : '□ ', r.correct ? mint : gold)),
        c('   ' + list.filter((r) => r.correct).length + '/' + list.length, ink),
      ])
  })
  rows.push([], [c('ECDICT frequency ranks', muted)], [])
  const missed = results.filter((r) => !r.correct)
  if (missed.length)
    rows.push([c('Review', gold)], ...flow.wrap(missed.map((r) => r.answer).join('  '), w, text))
  return rows
}
function content(w: number): Row[] {
  flow = new Flow()
  if (done) return summary(w)
  const r = article(),
    q = exercise(),
    split = w >= 99
  const leftSize = split ? Math.floor(w * 0.58) : w
  const rightSize = split ? w - leftSize - 5 : w
  const roomy = renderer.height >= 31 || split
  const left: Row[] = [
    [
      c(r.genre.toUpperCase(), mint, true),
      c('   /   ' + r.body.trim().split(/\s+/).length + ' WORDS', muted),
    ],
  ]
  if (roomy) left.push([])
  left.push(...flow.wrap(r.title, leftSize, ink, { strong: true }))
  for (const [i, para] of r.body.split(/\n+/).entries()) {
    if (roomy) left.push([])
    left.push(...flow.wrap(para, leftSize, text, { prefix: [c(number(i + 1) + '  ', dim)] }))
  }
  const right: Row[] = [
    [
      c('FILL THE GAP', blue, true),
      c('   /   ' + number((current % 2) + 1) + ' OF ' + number(r.questions.length), muted),
    ],
  ]
  if (roomy) right.push([])
  questionStart = flow.tokens.length
  right.push(...flow.wrap(q.sentence, rightSize, ink, { strong: true }))
  if (roomy) right.push([])
  const grid = !split && rightSize >= 48
  choices.forEach((word, i) => {
    const correct = graded && word === q.answer
    const active = i === picked
    const color = correct ? mint : active ? (graded ? '#ff9b95' : blue) : text
    const row = flow.wrap(word, rightSize, color, {
      choice: i,
      prefix: [
        c(
          ' ' + letters[i] + ' ',
          active || correct ? base : blue,
          true,
          active || correct ? color : tile,
        ),
        pad(2),
      ],
    })[0]
    if (grid && i % 2) {
      const prev = right.at(-1)!
      prev.push(pad(Math.floor(w / 2) - width(prev)), ...row)
    } else {
      if (split && renderer.height >= 27) right.push([])
      right.push(row)
    }
  })
  if (graded) {
    const last = results.at(-1)!
    right.push(
      [],
      [
        c(
          last.correct ? 'Correct' : last.skip ? 'Skipped' : 'Missed',
          last.correct ? mint : gold,
          true,
        ),
        c('   /   ' + q.answer, ink, true),
      ],
    )
  }
  if (roomy) right.push([])
  if (hint) {
    right.push(...flow.wrap(q.hint, rightSize, gold, { prefix: [c('Hint  ', gold, true)] }))
  } else if (roomy) right.push([c('H  Show a hint', muted)])
  if (!split) return [...left, [line(w)], ...right]
  return Array.from({ length: Math.max(left.length, right.length) }, (_, i) => {
    const a = left[i] ?? []
    return [...a, pad(leftSize - width(a) + 2), c('│', dim), pad(2), ...(right[i] ?? [])]
  })
}

const renderer = await createCliRenderer({
  useMouse: true,
  // Handle Ctrl+C before it can quit the renderer or select answer C.
  exitOnCtrlC: false,
  screenMode: 'alternate-screen',
  backgroundColor: base,
  consoleMode: 'disabled',
  useKittyKeyboard: null,
})
function hit(x: number, y: number) {
  let previous
  for (const cell of screen[y] ?? []) {
    x -= cell.text.length
    if (x < 0) return cell.text === ' ' && previous?.index !== undefined ? previous : cell
    previous = cell
  }
}
const canvas = new TextRenderable(renderer, {
  id: 'reading',
  width: '100%',
  height: '100%',
  wrapMode: 'none',
  selectable: false,
  onMouseDown(e) {
    if (e.button !== 0 || command !== undefined) return
    commandMessage = ''
    const part = hit(e.x, e.y)
    dragging = part?.index !== undefined
    if (part?.choice !== undefined && part.index === undefined && !graded) choose(part.choice)
    if (part?.index !== undefined) select(part.index)
    else if (part?.choice === undefined) {
      reset()
      paint()
    }
  },
  onMouseDrag(e) {
    const i = hit(e.x, e.y)?.index
    if (dragging && i !== undefined && cursor.focus !== i) select(cursor.anchor, i)
  },
  onMouseUp(e) {
    const i = hit(e.x, e.y)?.index
    if (dragging && i !== undefined && cursor.focus !== i) select(cursor.anchor, i)
    dragging = false
  },
  onMouseScroll(e) {
    movePage(e.scroll?.direction === 'up' ? -3 : 3)
  },
})
renderer.root.add(canvas)
function movePage(n: number) {
  if (gloss)
    glossOffset = Math.max(
      0,
      glossOffset + Math.sign(n) * Math.min(Math.abs(n), 5, Math.floor(renderer.height / 4)),
    )
  else scroll = Math.max(0, scroll + n)
  paint()
}
function paint() {
  const h = renderer.height,
    margin = renderer.width >= 88 ? 3 : 1,
    w = renderer.width - 2 * margin
  if (w < 44 || h < 12) {
    canvas.content = 'Resize to at least 46 x 12.   Q  Quit'
    screen = []
    return
  }
  const body = content(w)
  const footer: Row[] = []
  if (gloss && !commandMessage) {
    const lines = splitGloss(gloss, w - 10)
    const cap = Math.min(5, Math.floor(h / 4))
    glossOffset = Math.min(glossOffset, Math.max(0, lines.length - cap))
    footer.push([line(w)])
    lines
      .slice(glossOffset, glossOffset + cap)
      .forEach((s, i) =>
        footer.push([c(i ? '          ' : source.padEnd(10), mint, true), c(s, ink)]),
      )
    if (lines.length > cap) footer.push([c('PgUp / PgDn   More translation', muted)])
  }
  if (status && !commandMessage) footer.push([c(status.slice(0, w), gold)])
  const keys = (pairs: string[]) => {
    const row = pairs.flatMap((s) => {
      const [k, ...rest] = s.split(' ')
      return [c(k, mint, true), c(' ' + rest.join(' ') + '   ', muted)]
    })
    while (width(row) > w && row.length >= 2) row.splice(-2)
    return row
  }
  footer.push([line(w)])
  if (command !== undefined) {
    footer.push(keys(['Enter Run', 'Esc Cancel', ':help Commands']))
    footer.push([c(':' + command, mint, true), c(' ', base, false, mint)])
  } else if (commandMessage) {
    for (const row of commandMessage.split('\n')) footer.push([c(row, gold)])
  } else if (done) footer.push(keys(['Enter Finish', 'Q Quit', ': Commands']))
  else if (cursor.focus >= 0) {
    footer.push(
      keys([
        gloss ? 'Enter Hide' : 'Enter Translate',
        cursor.mode === 'NORMAL' ? 'Esc Quiz' : 'Esc/Ctrl+C Normal',
        'Space Listen',
        'F Save',
      ]),
    )
    if (h >= 20)
      footer.push(
        keys(
          cursor.mode === 'NORMAL'
            ? ['hjkl Move', 'v Select', 'vis Sentence', 'vip Paragraph', 'Shift+←/→ Extend']
            : ['hjkl Move', 'o Swap ends', 'is Sentence', 'ip Paragraph', 'v Toggle'],
        ),
      )
  } else {
    footer.push(
      keys([
        ...(graded
          ? ['Enter Next']
          : ['A-D Choose', picked < 0 ? 'Enter Skip' : 'Enter Submit', 'H Hint']),
        'Q Quit',
        ': Commands',
      ]),
    )
    if (h >= 20)
      footer.push(
        keys(
          w >= 72
            ? ['Click/drag Select text', 'Tab Read', 'S Sentence', 'Space Listen', 'v Visual']
            : ['Tab Read', 'S Sentence', 'Space Listen', 'v Visual'],
        ),
      )
  }
  const top: Row[] = []
  const progress = Array.from({ length: count }, (_, i) =>
    c(
      i < results.length ? '━' : i === current ? '━' : '─',
      i < results.length ? (results[i].correct ? mint : gold) : i === current ? blue : dim,
    ),
  )
  const label = [c('lingora', mint, true), c('  /  ', dim), c('Reading lab', ink, true)]
  if (cursor.focus >= 0 || cursor.prefix)
    label.push(
      c('  ' + (cursor.prefix || cursor.mode), cursor.mode === 'NORMAL' ? blue : gold, true),
    )
  if (w >= 100 && !done)
    label.push(
      c(
        '    ' +
          (generated.has(Math.floor(current / 2))
            ? 'Codex passage'
            : offline
              ? 'Offline'
              : 'Local passage') +
          '   /   ' +
          score() +
          ' correct',
        muted,
      ),
    )
  const end = [
    ...(w >= 72 ? [...progress, pad(2)] : []),
    c(number(Math.min(count, current + 1)) + ' / ' + number(count), ink, true),
  ]
  if (h >= 28) top.push([])
  top.push([...label, pad(w - width(label) - width(end)), ...end], [line(w)])
  if (h >= 25) top.push([])
  viewport = Math.max(1, h - top.length - footer.length)
  if (revealAnswer) {
    const last = body.findLastIndex((row) =>
      row.some((t) => t.choice !== undefined || t.color === gold),
    )
    if (last >= 0 && (last >= scroll + viewport || last < scroll))
      scroll = Math.max(0, last - viewport + 1)
    revealAnswer = false
  }
  if (showFocus) {
    const target = body.findIndex((r) => r.some((t) => t.index === cursor.focus))
    if (target < scroll) scroll = target
    if (target >= scroll + viewport) scroll = target - viewport + 1
    showFocus = false
  }
  scroll = Math.max(0, Math.min(scroll, body.length - viewport))
  if (body.length > viewport)
    top[h >= 25 ? top.length - 2 : top.length - 1] = [
      line(w - 18),
      c(
        '  PgUp / PgDn ' +
          (scroll ? '↑' : ' ') +
          (scroll + viewport < body.length ? '↓' : ' ') +
          '  ',
        muted,
      ),
    ]
  const main = body.slice(scroll, scroll + viewport)
  while (main.length < viewport) main.push([])
  screen = [...top, ...main, ...footer].map((r) => [pad(margin), ...r])
  const [first, last] = cursor.range(flow)
  const chunks = screen.flatMap((row, i) => {
    const parts = row.map((span, i) => {
      const idx = span.index
      const prev = row[i - 1]?.index
      const marked =
        idx !== undefined
          ? idx >= first && idx <= last
          : span.text === ' ' &&
            prev !== undefined &&
            prev >= first &&
            prev < last &&
            row[i + 1]?.index === prev + 1
      const chunk = fg(marked ? base : span.color)(span.strong ? bold(span.text) : span.text)
      const cursorEnd = cursor.mode !== 'NORMAL' && idx === cursor.focus && first !== last
      return marked || span.fill
        ? bg(marked ? (cursorEnd ? gold : mint) : span.fill!)(chunk)
        : chunk
    })
    if (i < h - 1) parts.push(fg(ink)('\n'))
    return parts
  })
  canvas.content = new StyledText(chunks)
}

function executeCommand(input: string) {
  const name = input.trim()
  if (!name) return
  if (name === 'help' || name === 'h') {
    commandMessage = [
      ':q  Quit      :q!  Cancel work and quit',
      ':w  Save selection to Vocabulary',
      ':wq  Save selection and quit',
      'Esc  Close help',
    ].join('\n')
  } else if (/^(q|quit|qa|qall|quitall)!?$/.test(name)) {
    if (pending && !name.endsWith('!')) {
      commandMessage = 'Busy. Use :q! to cancel and quit.'
    } else {
      renderer.destroy()
    }
  } else if (name === 'w' || name === 'write' || name === 'wq') {
    if (!selected()) commandMessage = 'Select a word or sentence first.'
    else if (pending) commandMessage = 'Busy. Try again when the lookup finishes.'
    else
      void lookup(true).then((saved) => {
        if (saved && name === 'wq' && !lifetime.signal.aborted) renderer.destroy()
      })
  } else {
    commandMessage = 'Unknown command. Try :help.'
  }
}

renderer.keyInput.on('keypress', (key) => {
  const k = key.name
  const interrupt = key.ctrl && k === 'c'
  const cancel = k === 'escape' || interrupt
  const enter = k === 'return' || k === 'enter'
  // Consume the entire command before dispatching any quiz or reading shortcuts.
  if (command !== undefined) {
    if (cancel || (k === 'backspace' && !command)) command = undefined
    else if (enter) {
      const input = command
      command = undefined
      executeCommand(input)
    } else if (k === 'backspace') command = command.slice(0, -1)
    else if (key.ctrl && k === 'u') command = ''
    else if (/^[ -~]$/.test(key.raw) && command.length < 40) command += key.raw
    if (!renderer.isDestroyed) paint()
    return
  }
  if (commandMessage) {
    commandMessage = ''
    paint()
    if (cancel || enter) return
  }
  if (key.raw === ':' && screen.length) {
    dragging = false
    cursor.prefix = ''
    command = ''
    paint()
    return
  }
  if (k === 'q') {
    renderer.destroy()
    return
  }
  if (cancel) {
    if (cursor.mode !== 'NORMAL') {
      select(cursor.focus)
    } else if (interrupt) {
      // Repeated Ctrl+C must never advance to another mode or quit the quiz.
      cursor.prefix = ''
      clearGloss()
      paint()
    } else {
      if (cursor.focus < 0 && !graded) hint = false
      reset()
      paint()
    }
    return
  }
  if (!screen.length) return
  if (key.ctrl && (k === 'u' || k === 'd')) {
    cursor.prefix = ''
    const distance = Math.max(1, Math.floor(viewport / 2))
    if (cursor.focus >= 0 && !gloss) {
      cursor.prefix = String(distance)
      cursor.handle(k === 'u' ? 'k' : 'j', flow)
      clearGloss()
      showFocus = true
    }
    movePage((k === 'u' ? -1 : 1) * distance)
    return
  }
  if (enter) {
    cursor.prefix = ''
    advance()
    return
  }
  if (k === 'pageup' || k === 'pagedown') {
    movePage((k === 'pageup' ? -1 : 1) * Math.max(1, viewport - 2))
    return
  }
  if (done) return
  const vim = cursor.handle(key.raw, flow)
  if (vim) {
    if (vim === 'moved') {
      clearGloss()
      showFocus = true
    }
    paint()
    return
  }
  if (/^[a-d1-4]$/.test(k)) {
    choose(/[1-4]/.test(k) ? Number(k) - 1 : letters.indexOf(k.toUpperCase()))
    return
  }
  if (k === 'h' && !graded) {
    reset()
    hint = !hint
    revealAnswer = true
    paint()
    return
  }
  if (k === 's') {
    const [a, b] = flow.bounds(cursor.focus < 0 ? questionStart : cursor.focus)
    select(a, b)
  }
  if (k === 'f' && cursor.focus >= 0) void lookup(true)
  if (k === 'space') {
    const text = selected() || exercise().sentence
    void speech.speak(text.replaceAll('___', ' blank '), store.readPronunciation()).catch(() => {
      if (!lifetime.signal.aborted) {
        status = 'Speech unavailable.'
        paint()
      }
    })
  }
  if (k === 'tab') {
    select(flow.section(cursor.focus, key.shift))
    return
  }
  if (['left', 'right', 'up', 'down'].includes(k)) {
    const back = k === 'left' || k === 'up'
    let next = cursor.focus < 0 ? 0 : cursor.focus + (back ? -1 : 1)
    if (cursor.focus >= 0 && (k === 'up' || k === 'down')) {
      const [a, b] = flow.bounds(cursor.focus)
      next = back ? flow.bounds(Math.max(0, a - 1))[0] : b + 1
    }
    next = Math.min(flow.tokens.length - 1, Math.max(0, next))
    select(key.shift && cursor.focus >= 0 ? cursor.anchor : next, next)
  }
})
renderer.on('resize', () => {
  showFocus = cursor.focus >= 0
  paint()
})
paint()
void refresh().catch(() => {})
await renderer.closed
lifetime.abort()
pending?.abort()
speech.stop()
codexServer.stop()
store.close()
