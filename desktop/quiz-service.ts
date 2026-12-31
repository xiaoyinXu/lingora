import { chmodSync, lstatSync, unlinkSync } from 'node:fs'
import { createConnection, createServer } from 'node:net'
import { join } from 'node:path'
import { parseStudy, type StudyRequest } from './reading-service.js'
import { runCodex } from './ai.js'
import type { Profile } from './ai-settings.js'
import { bank, maxCount, validSentence } from './quiz.js'

type Prompts = Record<string, string>
type Generate = (words: string[], signal: AbortSignal) => Promise<Prompts>
const choices = new Map(bank.flatMap(({ words }) => words.map((word) => [word, words] as const)))

function checked(raw: string, words: string[]): Prompts {
  const data = JSON.parse(raw)
  return Object.fromEntries(
    words.filter((w) => validSentence(data?.[w], choices.get(w)!)).map((w) => [w, data[w]]),
  )
}

export async function generatePrompts(words: string[], profile: Profile, signal: AbortSignal) {
  const prompt = [
    'Write a fresh English vocabulary quiz for a professional. Do not use tools.',
    'For each key write one natural English sentence of 10-20 words. Replace the key with exactly ___ surrounded by spaces. Use the exact word form.',
    'Make the context specific enough that only the key fits, not any of its alternatives. Do not include any of the options in the sentence.',
    'Use plain ASCII English. No labels or explanations. Vary the settings across everyday life, software projects, and decision making.',
    JSON.stringify(
      words.map((key) => ({ key, alternatives: choices.get(key)!.filter((w) => w !== key) })),
    ),
  ].join('\n')
  const outputSchema = {
    type: 'object',
    additionalProperties: false,
    required: words,
    properties: Object.fromEntries(words.map((word) => [word, { type: 'string' }])),
  }
  return checked(await runCodex(prompt, profile, { outputSchema, cancel: signal }), words)
}

// Fixed operations only. Never accept custom system prompts, files or database queries.
export function listenQuiz(
  dir: string,
  generate: Generate,
  study?: (request: StudyRequest, signal: AbortSignal) => Promise<unknown>,
) {
  const path = join(dir, 'quiz.sock')
  const server = createServer((socket) => {
    const abort = new AbortController()
    socket.on('error', () => socket.destroy())
    socket.on('close', () => abort.abort())
    socket.setTimeout(3000, () => socket.destroy())
    let buf = ''
    socket.setEncoding('utf8')
    let running = false
    socket.on('data', (part) => {
      if (running) return socket.destroy()
      buf += part
      if (buf.length > 1810) return socket.destroy()
      if (!buf.endsWith('\n')) return
      running = true
      socket.setTimeout(95000)
      const request = parseStudy(buf.slice(0, -1))
      if (request && study) {
        void study(request, abort.signal).then(
          (data) => socket.end(JSON.stringify(data)),
          () => socket.end('{}'),
        )
        return
      }
      const words = buf.trim().split(' ')
      if (
        words.length > maxCount ||
        new Set(words).size !== words.length ||
        words.some((w) => !choices.has(w))
      )
        return socket.end('{}')
      void generate(words, abort.signal).then(
        (data) => socket.end(JSON.stringify(data)),
        () => socket.end('{}'),
      )
    })
  })
  server.maxConnections = 4
  server.on('error', () => console.warn('Quiz channel unavailable'))
  try {
    const old = lstatSync(path, { throwIfNoEntry: false })
    if (old?.isSocket() && old.uid === process.getuid?.()) unlinkSync(path)
    server.listen(path, () => {
      try {
        chmodSync(path, 0o600)
      } catch {
        server.close()
      }
    })
  } catch {
    console.warn('Quiz channel unavailable')
  }
  return () => server.close()
}

// Only a failed connection permits starting another server. Never resend a submitted batch.
export function requestPrompts(
  dir: string,
  words: string[],
  signal: AbortSignal,
  standalone: Generate,
): Promise<Prompts> {
  return requestQuiz(
    dir,
    words.join(' '),
    signal,
    () => standalone(words, signal),
    (raw) => checked(raw, words),
  )
}

export function requestQuiz<T>(
  dir: string,
  line: string,
  signal: AbortSignal,
  standalone: () => Promise<T>,
  parse: (raw: string) => T,
): Promise<T> {
  return new Promise((resolve, reject) => {
    const socket = createConnection({ path: join(dir, 'quiz.sock'), signal })
    let submitted = false
    let buf = ''
    socket.setTimeout(95000, () => socket.destroy())
    socket.on('connect', () => {
      submitted = true
      socket.write(line + '\n')
    })
    socket.setEncoding('utf8')
    socket.on('data', (part) => {
      buf += part
      if (buf.length > 65536) socket.destroy()
    })
    socket.on('error', (e: NodeJS.ErrnoException) => {
      if (!signal.aborted && !submitted && (e.code === 'ENOENT' || e.code === 'ECONNREFUSED'))
        resolve(standalone())
      else if (signal.aborted) {
        try {
          resolve(parse('{}'))
        } catch (error) {
          reject(error)
        }
      } else reject(e)
    })
    socket.on('close', () => {
      try {
        resolve(parse(buf))
      } catch (error) {
        reject(error)
      }
    })
  })
}
