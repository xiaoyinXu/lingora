import { validLanguage, defaultLanguage, type Language } from './language.js'
import {
  selectionDefaults,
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
import { ask, sceneFor, type Task } from './ai.js'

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
  type: Task | 'lookup' | 'review' | 'save'
  source: string
  result: string
  time: number
}
export type Action =
  | { op: 'lookup' | 'suggest'; text: string }
  | { op: 'save'; item: Item }
  | { op: 'remove'; id: number }
  | { op: 'grade'; id: number; grade: Grade }
  | { op: 'ai'; task: Task; text: string }
  | { op: 'state' | 'resetChat' }

const scheduler = fsrs({ enable_fuzz: false })
function clean(value: string, limit = 5000) {
  if (typeof value !== 'string' || !value.trim() || value.length > limit)
    throw Error('请检查输入长度。')
  return value.trim()
}

export class Store {
  private db: DatabaseSync
  private dict: DatabaseSync
  constructor(
    file: string,
    dictionary: string,
    private provider = ask,
  ) {
    this.dict = new DatabaseSync(dictionary, { readOnly: true })
    this.db = new DatabaseSync(file)
    this.db.exec(`
      PRAGMA journal_mode=WAL;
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
  peek(text: string) {
    return this.dict
      .prepare(
        'SELECT word,phonetic,translation,definition,tag,exchange,frequency FROM dictionary WHERE word=? ORDER BY word=? COLLATE BINARY DESC LIMIT 1',
      )
      .get(text, text) as (Entry & { frequency: number }) | undefined
  }
  savePreferences(
    key?: string,
    voice?: Pronunciation,
    selection?: SelectionSettings,
    ai?: AISettings,
    language?: Language,
  ) {
    this.atomic(() => {
      if (key !== undefined) this.writeShortcut(key)
      if (voice) this.writePronunciation(voice)
      if (language !== undefined) {
        if (!validLanguage(language)) throw Error('语言选项无效。')
        this.db.prepare("INSERT OR REPLACE INTO settings(key,value) VALUES('language',?)").run(language)
      }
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
      case 'ai': {
        const { task } = a
        if (!['en', 'zh', 'explain', 'chat', 'grammar'].includes(task)) throw Error('不支持的任务')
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
  cached?: boolean
  suggestions?: string[]
  corrections?: Correction[]
}
export type Bridge = {
  run: (action: Action) => Promise<Reply>
  aiSettings: () => Promise<AIInfo>
  pronunciation: () => Promise<VoiceSettings>
  selectionInfo: (open?: boolean) => Promise<SelectionInfo>
  listenSelection: (fn: (value: SelectionPayload | null) => void) => () => void
  panel: (action: 'ready' | 'resize' | 'close' | 'detail', id: number, height?: number) => void
  language: () => Promise<Language>
  resizeQuick: (height: number) => void
  onLanguage: (listener: (language: Language) => void) => () => void
  saveSettings: (
    key?: string,
    voice?: Pronunciation,
    selection?: SelectionSettings,
    ai?: AISettings,
    language?: Language,
  ) => Promise<Shortcut>
  speak: (text: string, preview?: Pronunciation) => Promise<void>
  stopSpeech: () => void
  shortcut: () => Promise<Shortcut>
  listen: (fn: (event: string) => void) => () => void
  window: (action: 'hide' | 'quick' | 'main' | 'translation', word?: string) => void
}
