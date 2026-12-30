import { imageDefaults, validateImageSettings, type ImageSettings } from './image-settings.js'
import { askVision, type VisionAction } from './vision.js'
import { dailyDefaults, validateDaily, type DailySettings } from './daily-settings.js'
import { randomUUID } from 'node:crypto'
import { Daily, type Lesson, type Part, type generateDaily } from './daily.js'
import { validLanguage, defaultLanguage, type Language } from './language.js'
import {
  selectionDefaults,
  validPanelSize,
  type PanelSize,
  type ResizeEdge,
  validateSelection,
  type SelectionInfo,
  type SelectionPayload,
  type SelectionSettings,
} from './selection.js'
import type { Pronunciation, VoiceSettings } from './voice.js'
import type { Shortcut } from './shortcut.js'
import { DatabaseSync } from 'node:sqlite'
import { corrections, type Correction } from './spelling.js'
import { createEmptyCard, fsrs, type Grade } from 'ts-fsrs'
import {
  defaultsAI,
  profileFor,
  validateAI,
  type AIInfo,
  type AISettings,
  type Profile,
} from './ai-settings.js'
import { catalog } from './models.js'
import { translationTarget } from './translation.js'
import { ask, sceneFor, type Task, type Context } from './ai.js'

export type Entry = {
  word: string
  phonetic: string
  translation: string
  definition: string
  tag: string
  exchange: string
}
export type Item = { front: string; back: string; kind: 'word' | 'sentence' }
export type Saved = Item & { id: number; due: number }
export type EventRow = {
  id: number
  type: Task | 'lookup' | 'review' | 'save' | 'quickChat'
  source: string
  result: string
  time: number
}
export type Action =
  | VisionAction
  | { op: 'lookup' | 'suggest'; text: string }
  | { op: 'save'; item: Item }
  | { op: 'remove'; id: number }
  | { op: 'grade'; id: number; grade: Grade }
  | { op: 'ai'; task: Exclude<Task, 'discuss'>; text: string }
  | { op: 'quickChat'; question: string; history: Context }
  | { op: 'discuss'; text: string; question: string; history: Context }
  | {
      op: 'imageChat'
      text: string
      question: string
      selection?: { text: string; history: Context }
    }
  | { op: 'state' | 'resetChat' }

const scheduler = fsrs({ enable_fuzz: false })
function clean(value: string, limit = 5000) {
  if (typeof value !== 'string' || !value.trim() || value.length > limit)
    throw Error('请检查输入长度。')
  return value.trim()
}

export class Store {
  private db: DatabaseSync
  readonly daily: Daily
  private dict: DatabaseSync
  constructor(
    file: string,
    dictionary: string,
    private provider = ask,
    generate?: typeof generateDaily,
  ) {
    this.dict = new DatabaseSync(dictionary, { readOnly: true })
    this.db = new DatabaseSync(file)
    this.daily = new Daily(
      this.db,
      () => this.readAI().base,
      generate,
      undefined,
      () => this.readDaily(),
    )
    this.db.exec(`
      PRAGMA journal_mode=WAL;
      CREATE TABLE IF NOT EXISTS widget_links (token TEXT PRIMARY KEY, lesson TEXT UNIQUE NOT NULL);
      CREATE TABLE IF NOT EXISTS settings (key TEXT PRIMARY KEY, value TEXT NOT NULL);
      CREATE TABLE IF NOT EXISTS cards (
        id INTEGER PRIMARY KEY, front TEXT COLLATE NOCASE UNIQUE, back TEXT, kind TEXT,
        due INTEGER, card TEXT
      );
      CREATE TABLE IF NOT EXISTS events (
        id INTEGER PRIMARY KEY, type TEXT, source TEXT, result TEXT, time INTEGER
      );
      CREATE INDEX IF NOT EXISTS by_type ON events(type,id);
      CREATE TABLE IF NOT EXISTS cache (task TEXT, source TEXT, result TEXT, PRIMARY KEY(task,source));
      CREATE TABLE IF NOT EXISTS conversation (start INTEGER);
      INSERT INTO conversation SELECT 0 WHERE NOT EXISTS (SELECT 1 FROM conversation);
    `)
  }
  readLanguage(): Language {
    const value = this.db.prepare("SELECT value FROM settings WHERE key='language'").get()?.value
    return validLanguage(value) ? value : defaultLanguage
  }
  cardEnabled() {
    return this.db.prepare("SELECT value FROM settings WHERE key='desktopCard'").get()?.value === 'on'
  }
  setCardEnabled(value: boolean) {
    this.db
      .prepare("INSERT OR REPLACE INTO settings(key,value) VALUES('desktopCard',?)")
      .run(value ? 'on' : 'off')
  }
  readPronunciation(): Pronunciation | undefined {
    const value = this.db.prepare("SELECT value FROM settings WHERE key='pronunciation'").get()?.value
    if (typeof value === 'string') {
      try {
        return JSON.parse(value)
      } catch {
        return undefined
      }
    }
  }
  writePronunciation(value: Pronunciation) {
    this.db
      .prepare("INSERT OR REPLACE INTO settings(key,value) VALUES('pronunciation',?)")
      .run(JSON.stringify(value))
  }
  readShortcut() {
    return this.db.prepare("SELECT value FROM settings WHERE key='quickShortcut'").get()?.value as
      | string
      | undefined
  }
  readPanelSize(): PanelSize | undefined {
    const raw = this.db
      .prepare("SELECT value FROM settings WHERE key='selectionPanelSize'")
      .get()?.value
    if (typeof raw !== 'string') return
    try {
      const size = JSON.parse(raw)
      if (validPanelSize(size)) return { width: size.width, height: size.height }
    } catch {
      /* Fall back to automatic sizing for a damaged preference. */
    }
  }
  writePanelSize(size?: PanelSize) {
    if (!size) {
      this.db.prepare("DELETE FROM settings WHERE key='selectionPanelSize'").run()
      return
    }
    if (!validPanelSize(size)) return
    this.db
      .prepare("INSERT OR REPLACE INTO settings(key,value) VALUES('selectionPanelSize',?)")
      .run(JSON.stringify({ width: size.width, height: size.height }))
  }
  readSelection(): SelectionSettings {
    const value = this.db.prepare("SELECT value FROM settings WHERE key='selection'").get()?.value
    if (typeof value === 'string') {
      try {
        return validateSelection(JSON.parse(value))
      } catch {
        return { ...selectionDefaults, enabled: false }
      }
    }
    return { ...selectionDefaults }
  }
  readDaily(): DailySettings {
    const raw = this.db.prepare("SELECT value FROM settings WHERE key='daily'").get()?.value
    if (typeof raw === 'string') {
      try {
        return validateDaily(JSON.parse(raw))
      } catch {
        // Ignore invalid preferences after migration or a manual edit.
      }
    }
    return dailyDefaults()
  }
  private aiDefaults?: AISettings
  readAI(): AISettings {
    const raw = this.db.prepare("SELECT value FROM settings WHERE key='ai'").get()?.value
    if (typeof raw === 'string') {
      try {
        return validateAI(JSON.parse(raw))
      } catch {
        /* Keep a malformed profile out of SDK calls. */
      }
    }
    return structuredClone((this.aiDefaults ??= defaultsAI(catalog().models)))
  }
  aiInfo(): AIInfo {
    return { ...catalog(), prefs: this.readAI() }
  }
  saved(text: string) {
    return !!this.db.prepare('SELECT 1 FROM cards WHERE front=?').get(text)
  }
  // WidgetKit may still display an older snapshot. A link can only add
  // material previously published by Lingora, never supply text or remove it.
  widgetToken(item: Lesson) {
    const payload = JSON.stringify(item)
    const row = this.db.prepare('SELECT token FROM widget_links WHERE lesson=?').get(payload)
    if (row) return String(row.token)
    const token = randomUUID()
    this.db.prepare('INSERT INTO widget_links(token,lesson) VALUES(?,?)').run(token, payload)
    this.db.exec(
      'DELETE FROM widget_links WHERE rowid NOT IN (SELECT rowid FROM widget_links ORDER BY rowid DESC LIMIT 128)',
    )
    return token
  }
  async saveWidgetLink(url: string) {
    const match = /^lingora:\/\/bookmark\/([a-f0-9-]{36})\/(word|sentence)$/.exec(url)
    if (!match) return false
    const row = this.db.prepare('SELECT lesson FROM widget_links WHERE token=?').get(match[1])
    if (!row) return false
    await this.savePart(match[2] === 'word' ? 'word' : 'sentence', JSON.parse(String(row.lesson)))
    return true
  }
  private async savePart(part: Part, item: Lesson) {
    const back = part === 'word' ? item.pos + ' ' + item.meaning : item.translation
    await this.run({ op: 'save', item: { kind: part, front: item[part], back } })
  }
  async bookmarkDaily(part: Part, front: string, save: boolean) {
    const item = this.daily.state.edition?.lessons[0]
    if (!item || item[part] !== front) return
    if (save) await this.savePart(part, item)
    else {
      const row = this.db.prepare('SELECT id FROM cards WHERE front=?').get(front)
      if (row) await this.run({ op: 'remove', id: Number(row.id) })
    }
  }
  peek(text: string) {
    return this.dict
      .prepare(
        'SELECT word,phonetic,translation,definition,tag,exchange,frequency FROM dictionary WHERE word=? ORDER BY word=? COLLATE BINARY DESC LIMIT 1',
      )
      .get(text, text) as (Entry & { frequency: number }) | undefined
  }
  readImages(): ImageSettings {
    const raw = this.db.prepare("SELECT value FROM settings WHERE key='imageSettings'").get()?.value
    if (typeof raw === 'string') {
      try {
        return validateImageSettings(JSON.parse(raw))
      } catch {
        /* fall back to defaults */
      }
    }
    return { ...imageDefaults }
  }
  imageConsent() {
    return (
      this.db.prepare("SELECT value FROM settings WHERE key='imageConsent'").get()?.value === 'yes'
    )
  }
  allowImages() {
    this.db.prepare("INSERT OR REPLACE INTO settings(key,value) VALUES('imageConsent','yes')").run()
  }
  savePreferences(
    key?: string,
    voice?: Pronunciation,
    selection?: SelectionSettings,
    ai?: AISettings,
    language?: Language,
    daily?: DailySettings,
    images?: ImageSettings,
  ) {
    this.atomic(() => {
      if (key !== undefined) this.writeShortcut(key)
      if (voice) this.writePronunciation(voice)
      if (language !== undefined) {
        if (!validLanguage(language)) throw Error('语言选项无效。')
        this.db.prepare("INSERT OR REPLACE INTO settings(key,value) VALUES('language',?)").run(language)
      }
      if (images !== undefined)
        this.db
          .prepare("INSERT OR REPLACE INTO settings(key,value) VALUES('imageSettings',?)")
          .run(JSON.stringify(validateImageSettings(images)))
      if (daily !== undefined)
        this.db
          .prepare("INSERT OR REPLACE INTO settings(key,value) VALUES('daily',?)")
          .run(JSON.stringify(validateDaily(daily)))
      if (ai !== undefined)
        this.db
          .prepare("INSERT OR REPLACE INTO settings(key,value) VALUES('ai',?)")
          .run(JSON.stringify(validateAI(ai, catalog().models)))
      if (selection)
        this.db
          .prepare("INSERT OR REPLACE INTO settings(key,value) VALUES('selection',?)")
          .run(JSON.stringify(validateSelection(selection)))
    })
  }
  writeShortcut(key: string) {
    this.db.prepare("INSERT OR REPLACE INTO settings(key,value) VALUES('quickShortcut',?)").run(key)
  }
  close() {
    this.daily.stop()
    this.db.close()
    this.dict.close()
  }
  private log(type: EventRow['type'], source: string, result: string) {
    this.db
      .prepare('INSERT INTO events(type,source,result,time) VALUES(?,?,?,?)')
      .run(type, source, result, Date.now())
  }
  private chats(limit: number) {
    return (
      this.db
        .prepare(
          "SELECT * FROM events WHERE type='chat' AND id>(SELECT start FROM conversation) ORDER BY id DESC LIMIT ?",
        )
        .all(limit) as EventRow[]
    ).reverse()
  }
  state() {
    const midnight = new Date().setHours(0, 0, 0, 0)
    return {
      daily: this.daily.state,
      saved: this.db
        .prepare('SELECT id,front,back,kind,due FROM cards ORDER BY id DESC')
        .all() as Saved[],
      events: this.db.prepare('SELECT * FROM events ORDER BY id DESC LIMIT 500').all() as EventRow[],
      done: Number(
        this.db
          .prepare("SELECT count(*) AS n FROM events WHERE type='review' AND time>=?")
          .get(midnight)!.n,
      ),
      chat: this.chats(100),
    }
  }
  private cacheKey(task: Task, profile: Profile) {
    // Preserve results created by the original Low configuration. Fast changes latency only.
    return profile.model === 'gpt-6.3-astra' && profile.effort === 'low'
      ? task
      : [task, profile.model, profile.effort].join(':')
  }
  private cached(task: string, text: string) {
    return this.db.prepare('SELECT result FROM cache WHERE task=? AND source=?').get(task, text)
      ?.result as string | undefined
  }
  private atomic(fn: () => void) {
    this.db.exec('BEGIN IMMEDIATE')
    try {
      fn()
      this.db.exec('COMMIT')
    } catch (error) {
      this.db.exec('ROLLBACK')
      throw error
    }
  }
  private discussionHistory(history: Context) {
    if (!Array.isArray(history)) throw Error('请检查输入长度。')
    return history.slice(-6).map((turn) => ({
      // An image turn can include OCR text, a blank line and a follow-up question.
      source: clean(turn?.source, 5000 + 2 + 1000),
      result: clean(turn?.result, 20000),
    }))
  }
  async run(a: Action): Promise<Reply> {
    switch (a.op) {
      case 'state':
        return { state: this.state() }
      case 'suggest': {
        const prefix = clean(a.text, 160).replace(/[!%_]/g, '!$&')
        const rows = this.dict
          .prepare(
            "SELECT word,frequency,tag FROM dictionary WHERE word LIKE ? ESCAPE '!' ORDER BY word=? DESC, frequency, word LIMIT 7",
          )
          .all(prefix + '%', a.text.trim())
        const text = a.text.trim()
        const first = rows[0]
        const guesses =
          first && (first.frequency !== 999999 || first.tag)
            ? []
            : corrections(
                this.dict,
                text,
                !!first && String(first.word).toLowerCase() === text.toLowerCase(),
              )
        return { suggestions: rows.map((r) => String(r.word)), corrections: guesses }
      }
      case 'lookup': {
        const q = clean(a.text, 160)
        const entry = this.peek(q)
        const term = entry?.word ?? q
        const prefs = this.readAI()
        const answer = prefs.cache
          ? this.cached(this.cacheKey('explain', profileFor(prefs, 'explain')), term)
          : undefined
        if (entry) this.log('lookup', term, entry.translation || entry.definition)
        const guesses =
          !entry || (entry.frequency === 999999 && !entry.tag) ? corrections(this.dict, q, !!entry) : []
        return { entry, answer, corrections: guesses }
      }
      case 'save': {
        const { kind, front, back } = a.item
        if (kind !== 'word' && kind !== 'sentence') throw Error('无效卡片')
        this.atomic(() => {
          const card = createEmptyCard()
          const r = this.db
            .prepare('INSERT OR IGNORE INTO cards(front,back,kind,due,card) VALUES(?,?,?,?,?)')
            .run(
              clean(front, 20000),
              clean(back, 20000),
              kind,
              card.due.getTime(),
              JSON.stringify(card),
            )
          if (r.changes) this.log('save', front, back)
        })
        break
      }
      case 'remove':
        this.db.prepare('DELETE FROM cards WHERE id=?').run(a.id)
        break
      case 'grade': {
        if (![1, 2, 3, 4].includes(a.grade)) throw Error('无效评分')
        this.atomic(() => {
          const row = this.db.prepare('SELECT * FROM cards WHERE id=? AND due<=?').get(a.id, Date.now())
          if (!row) throw Error('卡片已更新，请刷新。')
          const { card } = scheduler.next(JSON.parse(String(row.card)), new Date(), a.grade)
          this.db
            .prepare('UPDATE cards SET due=?, card=? WHERE id=?')
            .run(card.due.getTime(), JSON.stringify(card), a.id)
          this.log('review', String(row.front), ['', '忘记了', '困难', '记得', '简单'][a.grade])
        })
        break
      }
      case 'resetChat':
        this.db.exec('UPDATE conversation SET start=(SELECT coalesce(max(id),0) FROM events)')
        break
      case 'vision': {
        if (!this.imageConsent()) throw Error('已取消发送图片。')
        const scope = a.scope
        if (!['translate', 'chat', 'discuss'].includes(scope)) throw Error('不支持的任务')
        const question = a.question ? clean(a.question, scope === 'discuss' ? 1000 : 5000) : ''
        if (scope === 'translate' && question) throw Error('不支持的任务')
        const passage = scope === 'discuss' && a.passage ? clean(a.passage) : ''
        const history = !question
          ? []
          : scope === 'discuss'
            ? this.discussionHistory(a.history || [])
            : this.chats(6).map(({ source, result }) => ({ source, result }))
        const profile = profileFor(this.readAI(), question ? 'chat' : 'translate')
        const result = await askVision({ ...a, question, passage, history }, profile)
        this.log(
          scope === 'translate' ? result.target! : scope,
          [passage, result.source].filter(Boolean).join('\n\n'),
          result.answer,
        )
        return result
      }
      case 'imageChat': {
        const text = clean(a.text)
        const question = a.question === '' ? '' : clean(a.question, a.selection ? 1000 : 5000)
        const selected = a.selection?.text ? clean(a.selection.text) : ''
        const source = question ? text + '\n\n' + question : text
        const passage = selected ? selected + '\n\n' + text : text
        const task = question ? 'discuss' : translationTarget(text)
        const profile = profileFor(this.readAI(), sceneFor(task))
        const context = !question
          ? []
          : a.selection
            ? this.discussionHistory(a.selection.history)
            : this.chats(6).map(({ source, result }) => ({ source, result }))
        const answer = await this.provider(
          task,
          question || text,
          context,
          profile,
          question ? passage : undefined,
        )
        this.log(
          a.selection ? 'discuss' : 'chat',
          selected ? selected + '\n\n' + source : source,
          answer,
        )
        return { answer }
      }
      case 'quickChat': {
        // The quick window owns this conversation. Never include the main tutor's chat.
        const question = clean(a.question, 1000)
        const history = this.discussionHistory(a.history)
        const profile = profileFor(this.readAI(), 'chat')
        const answer = await this.provider('chat', question, history, profile)
        this.log('quickChat', question, answer)
        return { answer }
      }
      case 'discuss': {
        const passage = clean(a.text)
        const question = clean(a.question, 1000)
        const history = this.discussionHistory(a.history)
        const profile = profileFor(this.readAI(), sceneFor('discuss'))
        const answer = await this.provider('discuss', question, history, profile, passage)
        this.log('discuss', passage + '\n\n' + question, answer)
        return { answer }
      }
      case 'ai': {
        const { task } = a
        if (!['en', 'zh', 'explain', 'chat', 'grammar', 'summary'].includes(task))
          throw Error('不支持的任务')
        const text = clean(a.text, task === 'explain' ? 160 : 5000)
        const prefs = this.readAI()
        const profile = profileFor(prefs, sceneFor(task))
        const key = prefs.cache && task !== 'chat' ? this.cacheKey(task, profile) : undefined
        const hit = key ? this.cached(key, text) : undefined
        const context =
          task === 'chat' ? this.chats(6).map(({ source, result }) => ({ source, result })) : []
        const answer = hit ?? (await this.provider(task, text, context, profile))
        this.atomic(() => {
          if (!hit && key)
            this.db.prepare('INSERT OR REPLACE INTO cache VALUES(?,?,?)').run(key, text, answer)
          this.log(task, text, answer)
        })
        return { answer, cached: !!hit }
      }
      default:
        throw Error('未知操作')
    }
    return {}
  }
}
export type Snapshot = ReturnType<Store['state']>
export type Reply = {
  state?: Snapshot
  entry?: Entry
  answer?: string
  source?: string
  target?: 'en' | 'zh'
  cached?: boolean
  suggestions?: string[]
  corrections?: Correction[]
}
export type Bridge = {
  imageSettings: () => Promise<ImageSettings>
  scanImage: (bytes?: Uint8Array) => Promise<import('./image.js').ImageText | undefined>
  run: (action: Action) => Promise<Reply>
  aiSettings: () => Promise<AIInfo>
  pronunciation: () => Promise<VoiceSettings>
  selectionInfo: (open?: boolean) => Promise<SelectionInfo>
  listenSelection: (fn: (value: SelectionPayload | null) => void) => () => void
  panel: (
    action:
      | 'ready'
      | 'input'
      | 'passive'
      | 'resize'
      | 'close'
      | 'detail'
      | 'pin'
      | 'unpin'
      | 'saved'
      | 'reader'
      | 'reset'
      | 'keep-on-scroll'
      | 'dismiss-on-scroll',
    id: number,
    height?: number,
    width?: number,
  ) => void
  onManualResize: (listener: (id: number) => void) => () => void
  copySelectionText: (text: string) => Promise<void>
  resizePanel: (id: number, edge: ResizeEdge, size: PanelSize, finish: boolean) => void
  movePanel: (id: number, x: number, y: number) => void
  language: () => Promise<Language>
  dailySettings: () => Promise<DailySettings>
  retryDaily: () => void
  changeDaily: (part: Part | 'today') => void
  resizeQuick: (height: number) => void
  onLanguage: (listener: (language: Language) => void) => () => void
  saveSettings: (
    key?: string,
    voice?: Pronunciation,
    selection?: SelectionSettings,
    ai?: AISettings,
    language?: Language,
    daily?: DailySettings,
    images?: ImageSettings,
  ) => Promise<Shortcut>
  speak: (text: string, preview?: Pronunciation) => Promise<void>
  stopSpeech: () => void
  shortcut: () => Promise<Shortcut>
  listen: (fn: (event: string) => void) => () => void
  window: (action: 'hide' | 'quick' | 'main' | 'translation', word?: string) => void
}
