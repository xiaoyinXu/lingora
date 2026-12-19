import React, { useState, useEffect, useRef } from 'react'
import {
  Search,
  ArrowRight,
  Sparkles,
  BookOpen,
  X,
  ArrowUpRight,
  Languages,
  CornerDownLeft,
} from 'lucide-react'
import { api, useUI, request, Icon, Speak, Save, Busy, CopyText } from './shared'
import type { Entry, Reply } from '../desktop/store'

const forms: Record<string, string> = {
  p: '过去式',
  d: '过去分词',
  i: '现在分词',
  '3': '第三人称单数',
  r: '比较级',
  t: '最高级',
  s: '复数',
  '0': '原形',
}
function Definition({ entry }: { entry: Entry }) {
  const { navigate } = useUI()
  const changes = entry.exchange
    .split('/')
    .map((x) => x.split(':'))
    .filter(([k]) => forms[k])
  return (
    <>
      <div className="definition">{entry.translation || entry.definition}</div>
      {entry.tag && (
        <div className="tags">
          {entry.tag.split(' ').map((tag) => (
            <span key={tag}>{tag.toUpperCase()}</span>
          ))}
        </div>
      )}
      {!!entry.translation && entry.definition && (
        <>
          <h4>英文释义</h4>
          <div className="english">{entry.definition}</div>
        </>
      )}
      {!!changes.length && (
        <>
          <h4>词形变化</h4>
          <div className="forms">
            {changes.map(([k, v]) => (
              <span key={k}>
                {forms[k]} <button onClick={() => navigate('dict', v)}>{v}</button>
              </span>
            ))}
          </div>
        </>
      )}
    </>
  )
}
export function Lookup({ initial = '', quick = false }: { initial?: string; quick?: boolean }) {
  const { navigate, data } = useUI()
  const input = useRef<HTMLInputElement>(null)
  const [query, setQuery] = useState(initial)
  const [term, setTerm] = useState('')
  const [result, setResult] = useState<Reply>({})
  const [choices, setChoices] = useState<string[]>([])
  const [selected, select] = useState(-1)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const seq = useRef(0)
  const { entry, answer } = result
  const front = entry?.word || term
  const recent = [
    ...new Set(data.events.filter((x) => x.type === 'lookup').map((x) => x.source)),
  ].slice(0, 6)
  async function lookup(raw: string) {
    const text = raw.trim()
    if (!text) return
    const id = ++seq.current
    setChoices([])
    setQuery(text)
    setError('')
    setBusy(false)
    try {
      const reply = await request({ op: 'lookup', text })
      if (id === seq.current) {
        setResult(reply)
        setTerm(text)
        setChoices([])
        select(-1)
      }
    } catch (e) {
      if (id === seq.current) setError((e as Error).message)
    }
  }
  useEffect(() => {
    if (initial) void lookup(initial)
    if (quick)
      return api.listen((event) => {
        if (event === 'focus') {
          input.current?.focus()
          input.current?.select()
        }
      })
  }, [initial])
  useEffect(() => {
    if (!query.trim() || query === term) return
    let live = true
    const handle = setTimeout(() => {
      request({ op: 'suggest', text: query })
        .then((r) => {
          if (live) setChoices(r.suggestions || [])
        })
        .catch(() => {})
    }, 120)
    return () => {
      live = false
      clearTimeout(handle)
    }
  }, [query, term])
  async function explain() {
    const id = ++seq.current
    setBusy(true)
    setError('')
    try {
      const reply = await request({ op: 'ai', task: 'explain', text: front })
      if (id === seq.current) setResult({ ...result, ...reply })
    } catch (e) {
      if (id === seq.current) setError((e as Error).message)
    } finally {
      if (id === seq.current) setBusy(false)
    }
  }
  function change(text: string) {
    seq.current++
    setQuery(text)
    setTerm('')
    setResult({})
    setError('')
    setBusy(false)
    select(-1)
    setChoices([])
  }
  function keys(e: React.KeyboardEvent<HTMLInputElement>) {
    if (e.nativeEvent.isComposing) return
    if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
      e.preventDefault()
      select((i) => Math.max(-1, Math.min(choices.length - 1, i + (e.key === 'ArrowDown' ? 1 : -1))))
    }
    if (e.key === 'Escape') setChoices([])
    if (e.key === 'Enter') {
      e.preventDefault()
      void lookup(choices[selected] || query)
    }
  }
  const meaning = entry?.translation || entry?.definition || answer
  return (
    <div className={'lookup ' + (quick ? 'quick' : '')}>
      <div className="searchbox">
        <Search />
        <input
          ref={input}
          autoFocus
          maxLength={160}
          placeholder="输入英文单词或短语"
          value={query}
          onChange={(e) => change(e.target.value)}
          onKeyDown={keys}
        />
        {query && (
          <Icon
            label="清空"
            onClick={() => {
              change('')
              input.current?.focus()
            }}
          >
            <X />
          </Icon>
        )}
        <button onClick={() => lookup(query)} aria-label="查询" className="primary">
          {quick ? (
            <CornerDownLeft size={17} />
          ) : (
            <>
              查词 <ArrowRight size={16} />
            </>
          )}
        </button>
      </div>
      <div className="lookupBody">
        {error && <div className="error">{error}</div>}
        {!term && !!choices.length && (
          <div className="panel suggestions">
            {choices.map((c, i) => (
              <button className={selected === i ? 'chosen' : ''} key={c + i} onClick={() => lookup(c)}>
                {c}
                <ArrowUpRight size={15} />
              </button>
            ))}
          </div>
        )}
        {!term && !choices.length && (
          <div className="panel prompts">
            <div className="row">
              <BookOpen size={18} />
              {recent.length ? '最近查词' : '试试这些词'}
            </div>
            <div className="chips">
              {(recent.length ? recent : ['resilient', 'serendipity', 'clarify', 'figure out']).map(
                (c) => (
                  <button key={c} onClick={() => lookup(c)}>
                    {c}
                  </button>
                ),
              )}
            </div>
            {!quick && <p>离线词典 · ECDICT　770,611 条词条</p>}
          </div>
        )}
        {term && (
          <div className="panel detail">
            <div className="row">
              <h2>{front}</h2>
              <Speak text={front} />
              <div className="grow" />
              {meaning && <Save front={front} back={meaning} kind="word" />}
            </div>
            {entry?.phonetic && <div className="ipa">/{entry.phonetic}/</div>}
            {entry ? <Definition entry={entry} /> : <p>离线词典中没有找到这个词。可以试试 AI 讲解。</p>}
            {answer ? (
              <div className="aiAnswer">
                <div className="row">
                  <Sparkles size={17} /> AI 讲解
                  <div className="grow" />
                  <CopyText text={answer} />
                </div>
                {answer}
              </div>
            ) : (
              <div className="row buttons">
                <button className="soft" disabled={busy} onClick={explain}>
                  {busy ? <Busy /> : <Sparkles size={16} />}
                  {busy ? '正在讲解…' : 'AI 深度讲解'}
                </button>
                {!quick && (
                  <button className="plain" onClick={() => navigate('translate', term)}>
                    <Languages size={16} />
                    翻译
                  </button>
                )}
              </div>
            )}
          </div>
        )}
      </div>
      {quick && (
        <footer>
          <span>↵ 查词　 esc 关闭</span>
          <button onClick={() => api.window('main', term)}>
            打开 Lingora <ArrowUpRight size={14} />
          </button>
        </footer>
      )}
    </div>
  )
}
