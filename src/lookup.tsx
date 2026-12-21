import { useLanguage } from './language'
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
import { quickTarget } from '../desktop/quick'
import type { Entry, Reply } from '../desktop/store'

function Definition({ entry }: { entry: Entry }) {
  const { t } = useLanguage()

  const forms: Record<string, string> = {
    p: t('过去式'),
    d: t('过去分词'),
    i: t('现在分词'),
    '3': t('第三人称单数'),
    r: t('比较级'),
    t: t('最高级'),
    s: t('复数'),
    '0': t('原形'),
  }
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
          <h4>{t('英文释义')}</h4>
          <div className="english">{entry.definition}</div>
        </>
      )}
      {!!changes.length && (
        <>
          <h4>{t('词形变化')}</h4>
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
  const { language, t, message: localize } = useLanguage()

  const { navigate, data } = useUI()
  const input = useRef<HTMLInputElement>(null)
  const multiline = useRef<HTMLTextAreaElement>(null)
  const [translated, setTranslated] = useState<'en' | 'zh'>()
  const [query, setQuery] = useState(initial)
  const [term, setTerm] = useState('')
  const [result, setResult] = useState<Reply>({})
  const [choices, setChoices] = useState<string[]>([])
  const [selected, select] = useState(-1)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const seq = useRef(0)
  const { entry, answer } = result
  const intent = quick ? quickTarget(query) : 'word'
  const exact = choices.some((c) => c.toLowerCase() === query.trim().toLowerCase())
  const translateHint =
    quick &&
    (translated || intent === 'en' || intent === 'zh' || (intent === 'phrase' && !entry && !exact))
  const direction = (translated ?? intent) === 'en' ? t('中译英') : t('英译中')
  const front = entry?.word || term
  const recent = [
    ...new Set(data.events.filter((x) => x.type === 'lookup').map((x) => x.source)),
  ].slice(0, 6)
  async function lookup(raw: string, forceTranslate = false, fromDictionary = false) {
    const text = raw.trim()
    if (!text || (busy && text === term)) return
    if (text.length > (quick ? 5000 : 160)) {
      setError(t('输入过长，请缩短后重试。'))
      return
    }
    const id = ++seq.current
    setChoices([])
    setQuery(text)
    setError('')
    setTerm(text)
    select(-1)
    setResult({})
    setTranslated(undefined)
    setBusy(false)
    try {
      const target = quick && !fromDictionary ? quickTarget(text, forceTranslate) : 'word'
      if (target === 'word' || target === 'phrase') {
        const reply = await request({ op: 'lookup', text })
        if (id !== seq.current) return
        if (target === 'word' || reply.entry || reply.answer) {
          setResult(reply)
          return
        }
      }
      const task = target === 'en' ? 'en' : 'zh'
      setTranslated(task)
      setBusy(true)
      const reply = await request({ op: 'ai', task, text })
      if (id === seq.current) setResult(reply)
    } catch (e) {
      if (id === seq.current) setError((e as Error).message)
    } finally {
      if (id === seq.current) setBusy(false)
    }
  }
  useEffect(() => {
    if (initial) void lookup(initial)
    if (quick)
      return api.listen((event) => {
        if (event === 'focus') {
          multiline.current?.focus()
          multiline.current?.select()
        }
      })
  }, [initial])
  useEffect(() => {
    if (!query.trim() || query === term || query.length > 160 || intent === 'en' || intent === 'zh')
      return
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
  }, [query, term, intent])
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
    setTranslated(undefined)
    setResult({})
    setError('')
    setBusy(false)
    select(-1)
    setChoices([])
  }
  function keys(e: React.KeyboardEvent<HTMLInputElement | HTMLTextAreaElement>) {
    if (e.nativeEvent.isComposing) return
    if (choices.length && (e.key === 'ArrowDown' || e.key === 'ArrowUp')) {
      e.preventDefault()
      select((i) => Math.max(-1, Math.min(choices.length - 1, i + (e.key === 'ArrowDown' ? 1 : -1))))
    }
    if (e.key === 'Escape') setChoices([])
    if (e.key === 'Enter') {
      if (quick && e.shiftKey) return
      e.preventDefault()
      if (quick && (e.metaKey || e.ctrlKey)) void lookup(query, true)
      else void lookup(choices[selected] || query, false, !!choices[selected])
    }
  }
  const meaning = entry?.translation || entry?.definition || answer
  return (
    <div className={'lookup ' + (quick ? 'quick' : '')}>
      <div className="searchbox">
        <Search />
        {quick ? (
          <textarea
            ref={multiline}
            rows={1}
            autoFocus
            maxLength={5000}
            aria-label={t('快捷查词与翻译')}
            placeholder={t('查单词、短语，或输入中英文句子翻译')}
            value={query}
            onChange={(e) => change(e.target.value)}
            onKeyDown={keys}
          />
        ) : (
          <input
            ref={input}
            autoFocus
            maxLength={160}
            placeholder={t('输入英文单词或短语')}
            value={query}
            onChange={(e) => change(e.target.value)}
            onKeyDown={keys}
          />
        )}
        {query && (
          <Icon
            label={t('清空')}
            onClick={() => {
              change('')
              ;(quick ? multiline.current : input.current)?.focus()
            }}
          >
            <X />
          </Icon>
        )}
        <button
          onClick={() => lookup(query)}
          aria-label={translateHint ? t('翻译') : t('查询')}
          disabled={busy}
          className="primary"
        >
          {quick ? (
            <>
              {translateHint && direction}
              <CornerDownLeft size={17} />
            </>
          ) : (
            <>
              {language === 'en' ? t('查询') : t('查词')} <ArrowRight size={16} />
            </>
          )}
        </button>
      </div>
      <div className="lookupBody">
        {error && <div className="error">{localize(error)}</div>}
        {!term && !!choices.length && (
          <div className="panel suggestions">
            {choices.map((c, i) => (
              <button
                className={selected === i ? 'chosen' : ''}
                key={c + i}
                onClick={() => lookup(c, false, true)}
              >
                {c}
                <ArrowUpRight size={15} />
              </button>
            ))}
          </div>
        )}
        {!term && !choices.length && translateHint && (
          <div className="quickHint">
            <Languages size={24} />
            <b>
              {t('按回车')}
              {direction}
            </b>
            <span>{t('未命中本地缓存时，会将原文发送给 Codex。')}</span>
            <span>
              {t('⇧ ↵ 换行　·')}　{query.length} / 5000
            </span>
          </div>
        )}
        {!term && !choices.length && !translateHint && (
          <div className="panel prompts">
            <div className="row">
              <BookOpen size={18} />
              {recent.length ? t('最近查词') : t('试试这些词')}
            </div>
            <div className="chips">
              {(recent.length ? recent : ['resilient', 'serendipity', 'clarify', 'figure out']).map(
                (c) => (
                  <button key={c} onClick={() => lookup(c, false, true)}>
                    {c}
                  </button>
                ),
              )}
            </div>
            {!quick && <p>{t('离线词典 · ECDICT　770,611 条词条')}</p>}
          </div>
        )}
        {translated && (
          <section className="quickTranslation">
            <div className="row">
              <Languages size={17} />
              {direction}
              <span className="grow" />
              <Speak text={term} />
              <CopyText text={term} />
            </div>
            <div className="quickSource">{term}</div>
            <div className="quickOutput">
              {busy ? (
                <span className="row">
                  <Busy />
                  {t('正在翻译…')}
                </span>
              ) : answer ? (
                <>
                  <div className="row">
                    <Sparkles size={16} />
                    {result.cached ? t('本地缓存') : t('Codex 翻译')}
                    <div className="grow" />
                    <Speak text={answer} />
                    <CopyText text={answer} />
                    <Save
                      kind="sentence"
                      front={translated === 'en' ? answer : term}
                      back={translated === 'en' ? term : answer}
                    />
                  </div>
                  <div className="quickAnswer">{answer}</div>
                </>
              ) : (
                <button className="soft" onClick={() => lookup(term, true)}>
                  {t('重试翻译')}
                </button>
              )}
            </div>
          </section>
        )}
        {term && !translated && (
          <div className="panel detail">
            <div className="row">
              <h2>{front}</h2>
              <Speak text={front} />
              <div className="grow" />
              {meaning && <Save front={front} back={meaning} kind="word" />}
            </div>
            {entry?.phonetic && <div className="ipa">/{entry.phonetic}/</div>}
            {entry ? (
              <Definition entry={entry} />
            ) : (
              <p>{t('离线词典中没有找到这个词。可以试试 AI 讲解。')}</p>
            )}
            {answer ? (
              <div className="aiAnswer">
                <div className="row">
                  <Sparkles size={17} /> {t('AI 讲解')}
                  <div className="grow" />
                  <CopyText text={answer} />
                </div>
                {answer}
              </div>
            ) : (
              <div className="row buttons">
                <button className="soft" disabled={busy} onClick={explain}>
                  {busy ? <Busy /> : <Sparkles size={16} />}
                  {busy ? t('正在讲解…') : t('AI 深度讲解')}
                </button>
                {quick ? (
                  <button className="plain" onClick={() => lookup(term, true)}>
                    <Languages size={16} />
                    {t('翻译')}
                  </button>
                ) : (
                  <button className="plain" onClick={() => navigate('translate', term)}>
                    <Languages size={16} />
                    {t('翻译')}
                  </button>
                )}
              </div>
            )}
          </div>
        )}
      </div>
      {quick && (
        <footer>
          <span>
            {translateHint ? t('↵ 翻译　⇧ ↵ 换行') : t('↵ 查词　⌘ ↵ 翻译')}　 {t('esc 关闭')}
          </span>
          <button
            onClick={() => api.window(translateHint ? 'translation' : 'main', term || query.trim())}
          >
            {t('打开 Lingora')} <ArrowUpRight size={14} />
          </button>
        </footer>
      )}
    </div>
  )
}
