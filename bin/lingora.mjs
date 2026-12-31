#!/usr/bin/env node
import { createInterface } from 'node:readline'
import { homedir } from 'node:os'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { execFileSync, spawnSync } from 'node:child_process'
import { existsSync } from 'node:fs'

const usage = `lingora test [1-20] [--offline]

  Test vocabulary in context. Default: 10 questions.
  Codex prepares new passages in the background. Use --offline for local study.
  A-D choose, Enter submit or skip, H hint, Q quit.
  Click or drag to select. Tab to start, arrows move, Shift+arrows extend.
  S sentence, Enter translate, Space listen, F save, Esc back.
  Vim: j/k move by row, h/l or b/w by word while reading. v selects words, V lines.
  Esc or Ctrl+C leaves Visual. In Normal, Esc returns to the quiz.
  Ctrl+C cancels the current action without quitting the interactive quiz.
  Type :help for commands, :q to quit, :q! to force quit, :w to save a selection.
  Try vis for a sentence, vip for a paragraph, or v2w for three words.`
const dir = join(homedir(), '.lingora')

async function freshPrompts(words, signal) {
  // Desktop diagnostics can include localized model errors. Keep the CLI English only.
  delete process.env.LINGORA_DEBUG
  const { requestPrompts, generatePrompts } = await import('../build/quiz-service.js')
  if (signal.aborted) return {}
  return requestPrompts(dir, words, signal, async () => {
    // The desktop app is not running. Use a short-lived server without opening a window.
    const { codexServer } = await import('../build/ai.js')
    const { defaultsAI, validateAI } = await import('../build/ai-settings.js')
    const { catalog } = await import('../build/models.js')
    let profile = defaultsAI(catalog().models).base
    const db = join(dir, 'lingora.db')
    if (existsSync(db)) {
      try {
        const raw = execFileSync(
          '/usr/bin/sqlite3',
          ['-readonly', db, "SELECT value FROM settings WHERE key='ai'"],
          {
            encoding: 'utf8',
            stdio: ['ignore', 'pipe', 'ignore'],
            timeout: 1000,
          },
        )
        profile = validateAI(JSON.parse(raw)).base
      } catch {
        // Use the model catalog on machines without sqlite3 or saved preferences.
      }
    }
    if (signal.aborted) return {}
    codexServer.start()
    try {
      return await generatePrompts(words, profile, signal)
    } finally {
      codexServer.stop()
    }
  })
}

async function quiz(count, offline) {
  const { draw, bands } = await import('../build/quiz.js')
  const questions = draw(count)
  const cancel = new AbortController()
  let fresh = {}
  let used = 0
  const results = []
  const input = createInterface({ input: process.stdin, output: process.stdout, historySize: 0 })
  input.on('SIGINT', () => input.close())
  const letters = 'ABCD'
  const show = () => {
    const q = questions[results.length]
    const generated = fresh[q.answer]
    const number = String(results.length + 1).padStart(String(count).length, '0')
    console.log(`\n${number}/${count}  ${generated || q.sentence}`)
    console.log('       ' + q.choices.map((word, i) => letters[i] + ') ' + word).join('   '))
    process.stdout.write('> ')
    return !!generated
  }
  console.log('Vocabulary  /  A-D or 1-4  /  Enter to skip  /  Q to finish')
  let generated = show()
  if (!offline && count > 1) {
    const words = questions.slice(1).map((q) => q.answer)
    void freshPrompts(words, cancel.signal).then(
      (data) => {
        fresh = data
      },
      () => {},
    )
  }
  try {
    for await (const line of input) {
      const key = line.trim().toUpperCase()
      if (key === 'Q') break
      if (!/^[A-D1-4?]?$/.test(key)) {
        process.stdout.write('Use A-D, 1-4, Enter or Q.\n> ')
        continue
      }
      const q = questions[results.length]
      const index =
        !key || key === '?' ? -1 : /[1-4]/.test(key) ? Number(key) - 1 : letters.indexOf(key)
      const correct = q.choices[index] === q.answer
      const skipped = index === -1
      results.push({ ...q, correct, skipped })
      if (generated) used++
      console.log(`${correct ? 'Correct' : skipped ? 'Skipped' : 'Missed'}  /  ${q.answer}`)
      if (results.length === count) break
      generated = show()
    }
  } finally {
    input.close()
    cancel.abort()
  }
  console.log()
  if (!results.length) return
  const hits = (rows) => rows.filter((q) => q.correct).length
  console.log(
    `Score  ${hits(results)}/${results.length}  /  ${results.filter((q) => q.skipped).length} skipped  /  ${used} Codex questions`,
  )
  const rows = bands.flatMap((band, i) => {
    const group = results.filter((q) => q.band === i)
    return group.length ? [band + ' ' + hits(group) + '/' + group.length] : []
  })
  console.log('Ranks  ' + rows.join('  |  '))
  const review = results.filter((q) => !q.correct).map((q) => q.answer)
  if (review.length) console.log('Review ' + review.join(', '))
}

const args = process.argv.slice(2)
const params = args.filter((arg) => arg !== '--offline')
if (args.includes('--help') || args.includes('-h')) {
  console.log(usage)
} else if (
  (params.length && params[0] !== 'test') ||
  params.length > 2 ||
  (params[1] !== undefined && !/^(?:[1-9]|1[0-9]|20)$/.test(params[1]))
) {
  console.error(usage)
  process.exitCode = 2
} else if (!existsSync(new URL('../build/quiz.js', import.meta.url))) {
  console.error('Run pnpm run build:cli in the Lingora repository first.')
  process.exitCode = 1
} else {
  try {
    const count = Number(params[1] || 10)
    const offline = args.includes('--offline')
    const bun = fileURLToPath(
      new URL('../node_modules/@oven/bun-darwin-aarch64/bin/bun', import.meta.url),
    )
    if (process.stdin.isTTY && process.stdout.isTTY) {
      const child = spawnSync(
        existsSync(bun) ? bun : 'bun',
        [
          fileURLToPath(new URL('../build/tui.js', import.meta.url)),
          String(count),
          ...(offline ? ['--offline'] : []),
        ],
        { stdio: 'inherit', env: { ...process.env, LINGORA_DEBUG: '' } },
      )
      if (child.error) throw child.error
      process.exitCode = child.status ?? 130
    } else await quiz(count, offline)
  } catch {
    console.error('Unable to run the test. Try pnpm run build:cli in the Lingora repository.')
    process.exitCode = 1
  }
}
