import { spawn, type ChildProcessWithoutNullStreams } from 'node:child_process'
import { mkdtempSync, rmdirSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { createInterface } from 'node:readline'
import type { Profile } from './ai-settings.js'

type Start = {
  thread: { id: string; ephemeral: boolean }
  model: string
  modelProvider: string
  reasoningEffort: string
  serviceTier: string | null
  sandbox: { type: string; networkAccess: boolean }
  approvalPolicy: string
}
type Notification = {
  threadId: string
  item?: { type: string; text: string; phase?: string }
  turn?: { id: string; status: string; error?: { message: string } }
}
type Pending = { fail: (error: Error) => void; receive: (data: unknown) => void }
type Turn = { fail: (error: Error) => void; receive: (method: string, data: Notification) => void }

// One private stdio transport per running app. Only the process is reused:
// each task gets a new ephemeral thread, including concurrent requests.
class Connection {
  private child: ChildProcessWithoutNullStreams
  private serial = 0
  private pending = new Map<number, Pending>()
  private turns = new Map<string, Turn>()
  private cwd = mkdtempSync(join(tmpdir(), 'lingora-codex-'))
  readonly ready: Promise<void>
  closed = false

  constructor(
    env: Record<string, string>,
    private disconnected: () => void,
  ) {
    const disabled = ['shell_tool', 'multi_agent', 'hooks', 'apps', 'plugins', 'memories']
    this.child = spawn(
      env.LINGORA_CLI,
      [
        'app-server',
        '--stdio',
        ...disabled.flatMap((key) => ['--disable', key]),
        '-c',
        'web_search="disabled"',
        '-c',
        'project_doc_max_bytes=0',
        '-c',
        'mcp_servers={}',
        '-c',
        'model_provider="openai"',
      ],
      { cwd: this.cwd, env },
    )
    const stop = () => this.stop()
    this.child.on('error', stop)
    this.child.stdin.on('error', stop)
    this.child.stdout.on('error', stop)
    this.child.stderr.on('error', stop)
    this.child.stderr.resume()
    this.child.once('close', () => {
      this.stop()
      try {
        rmdirSync(this.cwd)
      } catch {
        /* Never remove unexpected files. */
      }
    })
    createInterface({ input: this.child.stdout })
      .on('error', stop)
      .on('line', (line) => {
        if (this.closed) return
        try {
          const { id, method, params, error, result } = JSON.parse(line)
          if (id != null && method) {
            // This client never approves tool, authentication or input requests.
            this.write({ id, error: { code: -32601, message: 'Unsupported request' } })
          } else if (id != null) {
            const request = this.pending.get(id)
            if (error) request?.fail(Error(error.message))
            else request?.receive(result)
          } else if (params?.threadId) {
            this.turns.get(params.threadId)?.receive(method, params)
          }
        } catch {
          this.stop()
        }
      })
    this.ready = this.rpc('initialize', {
      clientInfo: { name: 'lingora', version: '0.1.0' },
      capabilities: { experimentalApi: false },
    }).then(() => this.write({ method: 'initialized', params: {} }))
  }

  private write(message: object) {
    if (this.closed) throw Error('Server closed')
    this.child.stdin.write(JSON.stringify(message) + '\n')
  }

  private rpc<T>(method: string, params: object): Promise<T> {
    const id = ++this.serial
    const timer = setTimeout(() => this.pending.get(id)?.fail(Error(method + ' timed out')), 5000)
    return new Promise<T>((resolve, reject) => {
      this.pending.set(id, { receive: (value) => resolve(value as T), fail: reject })
      this.write({ id, method, params })
    }).finally(() => {
      clearTimeout(timer)
      this.pending.delete(id)
    })
  }

  async check() {
    await this.ready
    await this.rpc('thread/loaded/list', { limit: 1 })
  }

  async open(profile: Profile) {
    await this.ready
    const r = await this.rpc<Start>('thread/start', {
      model: profile.model,
      serviceTier: profile.fast ? 'priority' : null,
      cwd: this.cwd,
      approvalPolicy: 'never',
      sandbox: 'read-only',
      ephemeral: true,
      config: { model_reasoning_effort: profile.effort },
    })
    if (
      !r.thread?.id ||
      !r.thread.ephemeral ||
      r.sandbox?.type !== 'readOnly' ||
      r.sandbox.networkAccess !== false ||
      r.approvalPolicy !== 'never' ||
      r.modelProvider !== 'openai' ||
      r.model !== profile.model ||
      r.reasoningEffort !== profile.effort ||
      (r.serviceTier === 'priority') !== profile.fast
    ) {
      if (r.thread?.id) this.unsubscribe(r.thread.id)
      throw Error('Incompatible server configuration')
    }
    return r.thread.id
  }

  private unsubscribe(threadId: string) {
    if (!this.closed)
      this.write({ id: ++this.serial, method: 'thread/unsubscribe', params: { threadId } })
  }

  run(threadId: string, request: Request) {
    const { text, profile, signal, imagePath, outputSchema } = request
    let answer = ''
    let turnId: string | undefined
    const interrupt = () => {
      if (turnId && !this.closed)
        this.write({ id: ++this.serial, method: 'turn/interrupt', params: { threadId, turnId } })
    }
    const abort = () => {
      this.turns.get(threadId)?.fail(Error('Canceled'))
      interrupt()
    }
    return new Promise<string>((resolve, reject) => {
      signal.throwIfAborted()
      signal.addEventListener('abort', abort, { once: true })
      this.turns.set(threadId, {
        fail: reject,
        receive: (method, { item, turn }) => {
          if (method === 'thread/closed') reject(Error('Codex thread closed'))
          if (method === 'turn/started') turnId = turn?.id
          if (
            method === 'item/completed' &&
            item?.type === 'agentMessage' &&
            (!item.phase || item.phase === 'final_answer')
          )
            answer = item.text.trim()
          if (method !== 'turn/completed') return
          if (turn?.status === 'completed' && answer) resolve(answer)
          else reject(Error(turn?.error?.message || 'Incomplete Codex response'))
        },
      })
      void this.rpc<{ turn: { id: string } }>('turn/start', {
        threadId,
        input: [
          { type: 'text', text, text_elements: [] },
          ...(imagePath ? [{ type: 'localImage', path: imagePath }] : []),
        ],
        outputSchema,
        effort: profile.effort,
        serviceTier: profile.fast ? 'priority' : null,
      })
        .then(({ turn }) => {
          if (turnId) return
          turnId = turn.id
          // Cancellation can race with the acknowledgement of turn/start.
          if (signal.aborted) interrupt()
        })
        .catch(reject)
    }).finally(() => {
      signal.removeEventListener('abort', abort)
      this.turns.delete(threadId)
      this.unsubscribe(threadId)
    })
  }

  stop() {
    if (this.closed) return
    this.closed = true
    this.disconnected()
    const error = Error('Codex server disconnected')
    for (const request of this.pending.values()) request.fail(error)
    for (const turn of this.turns.values()) turn.fail(error)
    this.child.stdin.end()
    if (this.child.pid && this.child.exitCode === null && !this.child.signalCode) this.child.kill()
  }
}

type Request = {
  text: string
  profile: Profile
  signal: AbortSignal
  imagePath?: string
  outputSchema?: unknown
}

// The Electron main process owns this service. CLI scripts and standalone
// SDK callers do not start a persistent process.
export class CodexServer {
  private connection?: Connection
  private state: 'inactive' | 'running' | 'stopped' = 'inactive'
  private restart?: NodeJS.Timeout
  private delay = 1000
  private active = 0
  private refresh?: Connection

  constructor(private env: () => Record<string, string>) {}

  start() {
    if (this.state === 'running') return
    this.state = 'running'
    this.delay = 1000
    this.connect()
  }

  private connect() {
    if (this.state !== 'running' || this.connection) return
    try {
      const server = new Connection(this.env(), () => {
        if (server !== this.connection) return
        this.connection = undefined
        this.refresh = undefined
        this.scheduleRestart()
      })
      this.connection = server
      void server.ready.catch(() => server.stop())
    } catch {
      this.scheduleRestart()
    }
  }

  // Bound the retry rate even if the CLI is missing or repeatedly crashes.
  private scheduleRestart() {
    if (this.state !== 'running' || this.restart) return
    this.restart = setTimeout(() => {
      this.restart = undefined
      this.connect()
    }, this.delay)
    this.restart.unref()
    this.delay = Math.min(this.delay * 2, 60000)
  }

  async resume() {
    if (this.state !== 'running') return
    clearTimeout(this.restart)
    this.restart = undefined
    this.connect()
    const server = this.connection
    if (!server) return
    try {
      await server.check()
      this.delay = 1000
    } catch {
      server.stop()
    }
  }

  async run(request: Request) {
    const { profile, signal } = request
    signal.throwIfAborted()
    if (this.state === 'stopped') throw Error('Shutting down')
    const server = this.connection
    if (!server || server === this.refresh) return
    this.active++
    let submitted = false
    try {
      const id = await server.open(profile)
      submitted = true
      // Never resubmit a turn, even if the connection breaks before its reply.
      const answer = await server.run(id, request)
      this.delay = 1000
      return answer
    } catch (error) {
      if (
        /timed out|unauthorized|401\b|not logged in|authentication|refresh token|token expired/i.test(
          String(error),
        )
      )
        this.refresh = server
      // The SDK can take over only before we send the prompt or image.
      if (!submitted && !signal.aborted && this.state === 'running') return
      throw error
    } finally {
      this.active--
      if (!this.active) this.refresh?.stop()
    }
  }

  stop() {
    this.state = 'stopped'
    clearTimeout(this.restart)
    this.restart = undefined
    this.connection?.stop()
  }
}
