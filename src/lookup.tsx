import { useImage } from './image'
import { SelectionChat } from './selection'
import { useLanguage } from './language'
import React, { useState, useEffect, useLayoutEffect, useRef } from 'react'
import {
  Search,
  ArrowRight,
  Sparkles,
  BookOpen,
  X,
  ArrowUpRight,
  Languages,
  Undo2,
  CornerDownLeft,
  MessagesSquare,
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
  const root = useRef<HTMLDivElement>(null)
  const input = useRef<HTMLInputElement>(null)
  const multiline = useRef<HTMLTextAreaElement>(null)
  const [translated, setTranslated] = useState<'en' | 'zh'>()
  const [query, setQuery] = useState(initial)
  const [term, setTerm] = useState('')
  const [result, setResult] = useState<Reply>({})
  const [correctedFrom, setCorrectedFrom] = useState('')
  const [prefixes, setPrefixes] = useState<string[]>([])
  const [selected, select] = useState(-1)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const seq = useRef(0)
  const [chat, setChat] = useState(false)
  function switchMode(next: boolean) {
    if (next === chat) {
      const field = next
        ? root.current?.querySelector<HTMLTextAreaElement>('.selectionCompose textarea')
        : multiline.current
      field?.focus()
      return
    }
    setChat(next)
  }
  useEffect(() => {
    if (!quick) return
    function modeKey(event: KeyboardEvent) {
      if (!event.altKey || event.ctrlKey || event.metaKey || event.shiftKey || event.isComposing)
        return
      // Option changes event.key on macOS (e.g. ¡ and ™). Match the physical keys.
      if (event.code !== 'Digit1' && event.code !== 'Digit2') return
      event.preventDefault()
      switchMode(event.code === 'Digit2')
    }
    window.addEventListener('keydown', modeKey)
    return () => window.removeEventListener('keydown', modeKey)
  }, [quick, chat])
  useLayoutEffect(() => {
    if (!quick) return
    if (!chat) multiline.current?.focus()
    root.current?.querySelector('.lookupBody')?.scrollTo(0, 0)
  }, [quick, chat])
  const image = useImage(busy, change, chat)
  const fromImage = quick && !!image.image
  const { entry, answer } = result
  const guesses = entry || answer ? [] : (result.corrections ?? [])
  const choices = [...guesses.map((g) => g.word), ...prefixes]
  const intent = quick ? quickTarget(query, fromImage) : 'word'
  const exact = choices.some((c) => c.toLowerCase() === query.trim().toLowerCase())
  const translateHint =
    quick &&
    (fromImage ||
      translated ||
      intent === 'en' ||
      intent === 'zh' ||
      (intent === 'phrase' && !entry && !exact))
  const direction = (translated ?? intent) === 'en' ? t('中译英') : t('英译中')
  const front = entry?.word || term
  const recent = quick
    ? []
    : [...new Set(data.events.filter((x) => x.type === 'lookup').map((x) => x.source))].slice(0, 6)
  useLayoutEffect(() => {
    if (!quick || !root.current) return
    // Measure the uncropped content, even when the result area has its own scrollbar.
    const sections = root.current.querySelectorAll<HTMLElement>(
      '.searchbox, .lookupContent, footer',
    )
    let pending: number | undefined
    const observer = new ResizeObserver(() => {
      const height = Array.from(sections).reduce(
        (sum, el) => sum + el.getBoundingClientRect().height,
        0,
      )
      clearTimeout(pending)
      // Avoid collapsing and expanding between consecutive suggestion requests.
      if (height < window.innerHeight && multiline.current?.value && !sections[1].offsetHeight) {
        pending = window.setTimeout(() => api.resizeQuick(height), 160)
      } else api.resizeQuick(height)
    })
    sections.forEach((section) => observer.observe(section))
    return () => {
      clearTimeout(pending)
      observer.disconnect()
    }
  }, [quick])
  async function lookup(raw: string, forceTranslate = false, fromDictionary = false) {
    const text = raw.trim()
    if (chat || (!text && !image.jpeg) || image.busy || (busy && text === term)) return
    if (text.length > (quick ? 5000 : 160)) {
      setError(t('输入过长，请缩短后重试。'))
      return
    }
    const id = ++seq.current
    setPrefixes([])
    setCorrectedFrom('')
    setQuery(text)
    setError('')
    setTerm(text)
    select(-1)
    setResult({})
    setTranslated(undefined)
    setBusy(false)
    try {
      const target =
        quick && !fromDictionary ? quickTarget(text, forceTranslate || fromImage) : 'word'
      if (target === 'word' || target === 'phrase') {
        const reply = await request({ op: 'lookup', text })
        if (id !== seq.current) return
        // Resolve a clear typo only after submission. Never replace a real
        // entry, a cached explanation, or an explicitly chosen spelling.
        const candidate = reply.corrections?.[0]
        if (!fromDictionary && !reply.entry && !reply.answer && candidate?.automatic) {
          const corrected = await request({ op: 'lookup', text: candidate.word })
          if (id !== seq.current) return
          if (corrected.entry) {
            setCorrectedFrom(text)
            setTerm(candidate.word)
            setQuery(candidate.word)
            setResult(corrected)
            return
          }
        }
        if (target === 'word' || reply.entry || reply.answer) {
          setResult(reply)
          if (!reply.entry && reply.corrections?.length) select(0)
          return
        }
      }
      const task = target === 'en' ? 'en' : 'zh'
      setTranslated(task)
      setBusy(true)
      const reply = image.jpeg
        ? await request({ op: 'vision', scope: 'translate', jpeg: image.jpeg, target: 'auto' })
        : await request({ op: 'ai', task, text })
      if (id !== seq.current) return
      if (reply.source && reply.target) {
        setQuery(reply.source)
        setTerm(reply.source)
        setTranslated(reply.target)
      }
      setResult(reply)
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
    const version = seq.current
    const handle = setTimeout(() => {
      request({ op: 'suggest', text: query })
        .then((r) => {
          if (!live || seq.current !== version) return
          setResult({ corrections: r.corrections })
          const prefix = r.suggestions || []
          const exact = prefix[0]?.toLowerCase() === query.trim().toLowerCase()
          setPrefixes(exact ? prefix : prefix.slice(0, 7 - (r.corrections?.length ?? 0)))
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
    setCorrectedFrom('')
    if (!text) image.clear()
    setQuery(text)
    setTerm('')
    setTranslated(undefined)
    setResult({})
    setError('')
    setBusy(false)
    select(-1)
    setPrefixes([])
  }
  function keys(e: React.KeyboardEvent<HTMLInputElement | HTMLTextAreaElement>) {
    if (e.nativeEvent.isComposing) return
    if (choices.length && (e.key === 'ArrowDown' || e.key === 'ArrowUp')) {
      e.preventDefault()
      select((i) =>
        Math.max(-1, Math.min(choices.length - 1, i + (e.key === 'ArrowDown' ? 1 : -1))),
      )
    }
    if (e.key === 'Escape') {
      setPrefixes([])
      setResult((prev) => ({ ...prev, corrections: [] }))
      select(-1)
    }
    if (e.key === 'Enter') {
      if (quick && e.shiftKey) return
      e.preventDefault()
      if (quick && (e.metaKey || e.ctrlKey)) void lookup(query, true)
      else void lookup(choices[selected] || query, false, !!choices[selected])
    }
  }
  const meaning = entry?.translation || entry?.definition || answer
  return (
    <div
      ref={root}
      className={['lookup', quick && 'quick imageInput', chat && 'chatOpen']
        .filter(Boolean)
        .join(' ')}
      {...(quick && !chat ? image.handlers : {})}
    >
      <div className="searchbox">
        <Search />
        {quick ? (
          <textarea
            ref={multiline}
            readOnly={image.busy}
            spellCheck={false}
            rows={1}
            autoFocus
            maxLength={5000}
            aria-label={t('快捷查词与翻译')}
            placeholder={t('查单词、短语，或输入中英文句子翻译')}
            value={query}
            onChange={(e) => {
              image.clear()
              setChat(false)
              change(e.target.value)
            }}
            onKeyDown={keys}
          />
        ) : (
          <input
            ref={input}
            spellCheck={false}
            autoFocus
            maxLength={160}
            placeholder={t('输入英文单词或短语')}
            value={query}
            onChange={(e) => change(e.target.value)}
            onKeyDown={keys}
          />
        )}
        {quick && image.button}
        {query && !image.busy && (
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
          disabled={chat || busy || image.busy || image.noText}
          className="primary"
        >
          {quick ? (
            <>
              {translateHint && (fromImage && !query ? t('翻译') : direction)}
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
        <div className="lookupContent">
          {quick && image.preview && <div className="quickImage">{image.preview}</div>}
          {error && (!chat || fromImage) && <div className="error">{localize(error)}</div>}
          {!chat && !!choices.length && (
            <div className="panel suggestions">
              {choices.map((c, i) => (
                <button
                  className={selected === i ? 'chosen' : ''}
                  key={c + i}
                  onClick={() => lookup(c, false, true)}
                >
                  {c}
                  {guesses[i] && <span>{guesses[i].meaning}</span>}
                  {selected === i ? <CornerDownLeft size={16} /> : <ArrowUpRight size={15} />}
                </button>
              ))}
            </div>
          )}
          {!chat && !fromImage && !term && !choices.length && translateHint && (
            <div className="quickHint">
              <Languages size={16} />
              <span>{t('未命中缓存时，原文会发送给 Codex。')}</span>
              <span className="grow" />
              <span>{query.length} / 5000</span>
            </div>
          )}
          {!quick && !query.trim() && (
            <div className="panel prompts">
              <div className="row">
                <BookOpen size={18} />
                {recent.length ? t('最近查词') : t('试试这些词')}
              </div>
              <div className="chips">
                {(recent.length
                  ? recent
                  : ['resilient', 'serendipity', 'clarify', 'figure out']
                ).map((c) => (
                  <button key={c} onClick={() => lookup(c, false, true)}>
                    {c}
                  </button>
                ))}
              </div>
              <p>{t('离线词典 · ECDICT　770,611 条词条')}</p>
            </div>
          )}
          {translated && (!chat || fromImage) && (
            <section className="quickTranslation">
              {!chat && (
                <>
                  <div className="row">
                    <Languages size={17} />
                    {direction}
                    <span className="grow" />
                    <Speak text={term} />
                    <CopyText text={term} />
                  </div>
                  <div className="quickSource">{term}</div>
                </>
              )}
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
          {quick && (
            <SelectionChat
              key={fromImage ? image.attachmentId : 'text'}
              baseImage={image.jpeg}
              text={fromImage ? query : ''}
              visible={chat}
              quick={fromImage ? 'image' : 'text'}
              translation={fromImage ? answer : undefined}
            />
          )}
          {!chat && term && !translated && (
            <div className="panel detail">
              {(entry || !guesses.length || answer) && (
                <div className="row">
                  <h2>{front}</h2>
                  {quick && entry?.phonetic && <span className="ipa">/{entry.phonetic}/</span>}
                  <Speak text={front} />
                  <div className="grow" />
                  {meaning && <Save front={front} back={meaning} kind="word" />}
                </div>
              )}
              {!quick && entry?.phonetic && <div className="ipa">/{entry.phonetic}/</div>}
              {entry ? (
                <Definition entry={entry} />
              ) : (
                !guesses.length && <p>{t('离线词典中没有找到这个词。可以试试 AI 讲解。')}</p>
              )}
              {correctedFrom && (
                <button className="spellingLink" onClick={() => lookup(correctedFrom, false, true)}>
                  <Undo2 size={14} /> {t('改查原拼写')} “{correctedFrom}”
                </button>
              )}
              {entry && result.corrections?.[0] && (
                <button
                  className="spellingLink"
                  onClick={() => lookup(result.corrections![0].word, false, true)}
                >
                  {t('猜你想搜')} {result.corrections[0].word} <ArrowUpRight size={14} />
                </button>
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
      </div>
      {quick && (
        <footer>
          <div className="quickModes">
            <button
              type="button"
              aria-label={t('查词 / 翻译')}
              aria-keyshortcuts="Alt+1"
              aria-pressed={!chat}
              onClick={() => switchMode(false)}
            >
              <Search size={13} />
              {t('查词 / 翻译')}
              <kbd>⌥1</kbd>
            </button>
            <button
              type="button"
              aria-label={t('快捷对话')}
              aria-keyshortcuts="Alt+2"
              aria-pressed={chat}
              onClick={() => switchMode(true)}
            >
              <MessagesSquare size={13} />
              {t('快捷对话')}
              <kbd>⌥2</kbd>
            </button>
          </div>
          <span
            className="quickKeys"
            title={
              chat
                ? t('↵ 发送　⇧ ↵ 换行')
                : translateHint
                  ? t('↵ 翻译　⇧ ↵ 换行')
                  : t('↵ 查词　⌘ ↵ 翻译')
            }
          >
            {chat ? '↵ ' + t('发送') : (translateHint ? '↵ ' : '⌘ ↵ ') + t('翻译')}
          </span>
          <button
            title={t('打开 Lingora')}
            onClick={() =>
              chat
                ? api.window('main')
                : api.window(translateHint ? 'translation' : 'main', term || query.trim())
            }
          >
            {t('打开 Lingora')} <ArrowUpRight size={14} />
          </button>
        </footer>
      )}
    </div>
  )
}
