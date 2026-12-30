import { useImage } from './image'
import { useLanguage } from './language'
import React, { useEffect, useLayoutEffect, useRef, useState } from 'react'
import {
  ArrowUpRight,
  ListCollapse,
  MessagesSquare,
  ArrowUp,
  Bookmark,
  BookOpen,
  Check,
  Languages,
  Pin,
  Maximize2,
  Minimize2,
  Sparkles,
  Volume2,
  X,
  Square,
  ShieldCheck,
} from 'lucide-react'
import { api, Busy, CopyText, Icon, request } from './shared'
import type { Context } from '../desktop/ai'
import type { Entry } from '../desktop/store'
import {
  edges,
  type PanelSize,
  type SelectionInfo,
  type SelectionPayload,
  type SelectionSettings,
} from '../desktop/selection'

export function AssistantPrefs({
  info,
  edit,
  refresh,
}: {
  info: SelectionInfo
  edit: (v: SelectionSettings) => void
  refresh: (open?: boolean) => void
}) {
  const { t } = useLanguage()

  const { prefs: s, available, trusted } = info
  const needs = s.enabled && s.mode !== 'service'
  const automatic = s.mode === 'smart' || s.mode === 'toolbar'
  return (
    <section className="assistantPrefs">
      <div className="settingCard">
        <div className="row">
          <b>{t('划词助手')}</b>
          <div className="grow" />
          <input
            type="checkbox"
            role="switch"
            aria-label={t('启用划词助手')}
            checked={s.enabled}
            onChange={(e) => edit({ ...s, enabled: e.target.checked })}
          />
        </div>
        <p className="muted">{t('普通划词只在本机处理。英文单词优先显示离线释义。')}</p>
      </div>
      {s.enabled && (
        <>
          <label className="row mode">
            {t('触发方式')}
            <span className="grow" />
            <select
              aria-label={t('触发方式')}
              value={s.mode}
              onChange={(e) => edit({ ...s, mode: e.target.value as SelectionSettings['mode'] })}
            >
              <option value="smart">{t('智能识别')}</option>
              <option value="toolbar">{t('浮动工具栏')}</option>
              <option value="service">{t('仅右键服务')}</option>
              <option value="shortcut">{t('仅快捷键')}</option>
            </select>
          </label>
          <p className="muted">
            {
              {
                smart: t('划词后可翻译、总结或对话。英文单词还会预览离线释义。'),
                toolbar: t('选中文字后仅显示工具栏，点击查词可展开释义。'),
                service: t('选中文字后，在支持的应用中右键 → 服务 → 用语屿查词或翻译。'),
                shortcut: t('在其他应用中选中文字后按全局查词键。请在「快捷键」中启用该键。'),
              }[s.mode]
            }
          </p>
          {automatic && (
            <label className="row delay">
              {t('弹出延迟')}
              <input
                type="range"
                aria-label={t('弹出延迟')}
                min={0}
                max={1500}
                step={100}
                value={s.delay}
                onChange={(e) => edit({ ...s, delay: Number(e.target.value) })}
              />
              <span>{s.delay} ms</span>
            </label>
          )}
          <div className="translatePref">
            <label className="row">
              {t('右键或快捷键查词时自动翻译')}
              <span className="grow" />
              <input
                type="checkbox"
                role="switch"
                checked={s.autoTranslate}
                onChange={(e) => edit({ ...s, autoTranslate: e.target.checked })}
              />
            </label>
            <p className="muted">
              {s.autoTranslate
                ? t('选中的短语和句子会自动翻译。未命中缓存时将发送给 Codex。')
                : t('右键和快捷键也会先显示划词菜单。')}
            </p>
          </div>
          <label className="row autoSpeak">
            {t('自动朗读查到的单词')}
            <input
              type="checkbox"
              checked={s.readAloud}
              onChange={(e) => edit({ ...s, readAloud: e.target.checked })}
            />
          </label>
          <label>
            {t('排除应用')} <span className="muted">{t('（应用名称或标识符，用逗号分隔）')}</span>
            <textarea
              rows={2}
              aria-label={t('排除应用')}
              value={s.excluded}
              maxLength={2048}
              onChange={(e) => edit({ ...s, excluded: e.target.value })}
            />
          </label>
          {!available ? (
            <div role="alert">{t('未找到 macOS 划词模块，请重新构建应用。')}</div>
          ) : (
            needs && (
              <div className="permission row">
                <ShieldCheck size={17} />
                {trusted ? t('辅助功能已授权') : t('跨应用划词需要辅助功能权限')}
                <span className="grow" />
                <button onClick={() => refresh(!trusted)}>
                  {trusted ? t('重新检测') : t('前往授权')}
                  <ArrowUpRight size={14} />
                </button>
              </div>
            )
          )}
        </>
      )}
    </section>
  )
}

export function SelectionChat({
  text,
  visible,
  quick,
  translation,
  baseImage,
}: {
  text: string
  visible: boolean
  quick?: 'text' | 'image'
  translation?: string
  baseImage?: Uint8Array
}) {
  const { t, message: localize } = useLanguage()
  const [history, update] = useState<Context>([])
  const [draft, change] = useState('')
  const [pending, send] = useState('')
  const [error, fail] = useState('')
  const image = useImage(!!pending, undefined, true)
  const standalone = quick === 'text'
  const prompt = standalone
    ? t('和我聊聊，或问个英语问题…')
    : quick
    ? baseImage
      ? t('针对图片提问…')
      : t('针对图片文字提问…')
    : t('针对选中内容提问…')
  const transcript = useRef<HTMLDivElement>(null)
  const input = useRef<HTMLTextAreaElement>(null)
  useLayoutEffect(() => {
    if (!visible) return
    const log = transcript.current!
    log.scrollTop = log.scrollHeight
    if (!pending) input.current?.focus({ preventScroll: true })
  }, [history, pending, visible])
  useLayoutEffect(() => {
    if (!visible || quick) return
    const log = transcript.current!
    let followLatest = true
    const track = () => {
      followLatest = log.scrollHeight - log.scrollTop - log.clientHeight < 3
    }
    const observer = new ResizeObserver(() => {
      if (followLatest) log.scrollTop = log.scrollHeight
    })
    log.addEventListener('scroll', track)
    observer.observe(log)
    return () => {
      log.removeEventListener('scroll', track)
      observer.disconnect()
    }
  }, [visible, quick])
  async function submit() {
    const question = draft.trim()
    const photo = image.image
    const jpeg = photo ? image.jpeg : baseImage
    if (
      (!question && !photo) ||
      pending ||
      image.busy ||
      image.noText ||
      (!standalone && !jpeg && !photo && !text)
    )
      return
    const source = [photo?.text, question].filter(Boolean).join('\n\n') || t('请查看图片')
    send(source)
    change('')
    fail('')
    try {
      const turns = translation ? [{ source: text, result: translation }, ...history] : history
      const selection = { text, history: turns.slice(-6) }
      const r = await request(
        jpeg
          ? {
              op: 'vision',
              scope: 'discuss',
              jpeg,
              question,
              passage: text,
              history: selection.history,
            }
          : photo
            ? { op: 'imageChat', text: photo.text, selection, question }
            : standalone
              ? { op: 'quickChat', question, history: selection.history }
              : { op: 'discuss', ...selection, question },
      )
      update((prev) => [...prev, { source, result: r.answer! }])
      image.clear()
    } catch (e) {
      fail((e as Error).message)
      change(question)
    } finally {
      send('')
    }
  }
  return (
    <div hidden={!visible} className="selectionChat imageInput" {...image.handlers}>
      <div className="selectionThread" ref={transcript} role="log">
        {history.map(({ source, result }, i) => (
          <React.Fragment key={i}>
            <div className="selectionQuestion">{source}</div>
            <div className="selectionReply">
              {result}
              <CopyText text={result} onError={fail} />
            </div>
          </React.Fragment>
        ))}
        {pending && (
          <>
            <div className="selectionQuestion">{pending}</div>
            <div className="row">
              <Busy />
              {t('正在回答…')}
            </div>
          </>
        )}
      </div>
      {error && (
        <div className="helperMessage" role="status">
          {localize(error)}
        </div>
      )}
      {!pending && image.preview}
      <div className="row selectionCompose">
        {image.button}
        <textarea
          ref={input}
          rows={2}
          value={draft}
          maxLength={1000}
          readOnly={!!pending}
          placeholder={image.image ? t('可直接发送翻译，或输入问题…') : prompt}
          aria-label={prompt}
          onChange={(e) => change(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === 'Enter' && !e.shiftKey && !e.nativeEvent.isComposing) {
              e.preventDefault()
              void submit()
            }
          }}
        />
        <button
          aria-label={t('发送')}
          title={t('发送')}
          disabled={
            (!draft.trim() && !image.image) ||
            !!pending ||
            image.busy ||
            image.noText ||
            (!standalone && !baseImage && !image.image && !text)
          }
          onClick={() => void submit()}
        >
          <ArrowUp size={17} />
        </button>
      </div>
    </div>
  )
}

type View = 'menu' | 'lookup' | 'translate' | 'summary' | 'chat'
type Result = 'explain' | 'translate' | 'summary'

function usePanelDrag(id: number): React.HTMLAttributes<HTMLDivElement> {
  const drag = useRef<{ x: number; y: number; pointer: number } | null>(null)
  return {
    onPointerDown(e) {
      if (e.button !== 0 || !e.isPrimary || (e.target as Element).closest('button')) return
      e.currentTarget.setPointerCapture(e.pointerId)
      drag.current = { x: e.clientX, y: e.clientY, pointer: e.pointerId }
    },
    onPointerMove(e) {
      const offset = drag.current
      if (offset?.pointer === e.pointerId && e.buttons & 1)
        api.movePanel(id, Math.round(e.screenX - offset.x), Math.round(e.screenY - offset.y))
    },
    onLostPointerCapture() {
      drag.current = null
    },
  }
}

function PanelEdges({
  id,
  onResize,
  onReset,
}: {
  id: number
  onResize: () => void
  onReset: () => void
}) {
  const { t } = useLanguage()
  const move = usePanelDrag(id)
  const start = useRef<{
    pointer: number
    x: number
    y: number
    width: number
    height: number
    last?: PanelSize
  } | null>(null)
  return (
    <>
      {edges.map((edge) => edge.length === 1 ? (
        <div
          key={edge}
          className={'moveEdge edge-' + edge}
          title={t('拖动浮窗，双击恢复自动大小')}
          onDoubleClick={onReset}
          {...move}
        />
      ) : (
        <div
          key={edge}
          className={'resizeEdge edge-' + edge}
          title={t('拖动调整大小，双击恢复自动大小')}
          onDoubleClick={onReset}
          onPointerDown={(e) => {
            if (e.button !== 0 || !e.isPrimary) return
            e.currentTarget.setPointerCapture(e.pointerId)
            start.current = {
              pointer: e.pointerId,
              x: e.screenX,
              y: e.screenY,
              width: window.innerWidth,
              height: window.innerHeight,
            }
          }}
          onPointerMove={(e) => {
            const from = start.current
            if (!from || from.pointer !== e.pointerId || !(e.buttons & 1)) return
            const dx = Math.round(e.screenX - from.x),
              dy = Math.round(e.screenY - from.y)
            if (!from.last && Math.abs(dx) + Math.abs(dy) < 3) return
            if (!from.last) onResize()
            from.last = {
              width: from.width + (edge.includes('e') ? dx : edge.includes('w') ? -dx : 0),
              height: from.height + (edge.includes('s') ? dy : edge.includes('n') ? -dy : 0),
            }
            api.resizePanel(id, edge, from.last, false)
          }}
          onLostPointerCapture={(e) => {
            const from = start.current
            if (from?.pointer !== e.pointerId) return
            if (from.last) api.resizePanel(id, edge, from.last, true)
            start.current = null
          }}
        />
      ))}
    </>
  )
}

function SelectionView({ item }: { item: SelectionPayload }) {
  const { language, t, message: localize } = useLanguage()

  const { id, text, kind } = item
  const word = kind === 'word'
  const [view, show] = useState<View>(
    item.autoTranslate ? 'translate' : item.auto && !item.preview ? 'lookup' : 'menu',
  )
  const [lookingUp, setLookingUp] = useState(false)
  const [entry, setEntry] = useState<Entry | undefined>(item.entry)
  const [answers, setAnswers] = useState<Partial<Record<Result, string>>>({})
  const [busy, wait] = useState<Partial<Record<Result, boolean>>>({})
  const [errors, report] = useState<Partial<Record<Result, string>>>({})
  const started = useRef(false)
  const [saved, save] = useState(item.saved)
  const [editing, edit] = useState(false)
  const needsKeyboard = view === 'chat' || editing
  useLayoutEffect(() => {
    api.panel(needsKeyboard ? 'input' : 'passive', id)
  }, [id, needsKeyboard])
  const [note, write] = useState('')
  const [message, notify] = useState('')
  const [reading, read] = useState('')
  const toolbarDrag = usePanelDrag(id)
  const body = useRef<HTMLDivElement>(null)
  const [pinned, pin] = useState(false)
  const [hasSize, remember] = useState(item.hasSize)
  const [layout, setLayout] = useState<'saved' | 'reader' | 'dragged' | 'auto'>(
    item.hasSize ? 'saved' : 'auto',
  )
  useEffect(() => {
    const closeOnEscape = (event: KeyboardEvent) => {
      if (event.key === 'Escape' && !event.isComposing) api.panel('close', id)
    }
    window.addEventListener('keydown', closeOnEscape)
    return () => window.removeEventListener('keydown', closeOnEscape)
  }, [id])
  const manualResize = () => {
    remember(true)
    setLayout('dragged')
  }
  useLayoutEffect(() => api.onManualResize(activeId => {
    if (activeId === id) manualResize()
  }), [id])
  const mode = view === 'menu' && layout === 'saved' ? 'auto' : layout
  const expanded = view !== 'menu' || mode === 'dragged'
  useLayoutEffect(() => {
    if (mode !== 'auto') {
      if (mode !== 'dragged') api.panel(mode, id)
      return
    }
    const node = body.current!
    const resize = () => api.panel('resize', id, node.offsetHeight, node.offsetWidth)
    resize()
    const observer = new ResizeObserver(resize)
    observer.observe(node)
    return () => observer.disconnect()
  }, [id, mode])
  useEffect(() => {
    if (item.readAloud && entry) void play(text)
  }, [entry])
  const meaning = entry?.translation || entry?.definition
  useEffect(() => {
    if (!item.autoTranslate || started.current) return
    started.current = true
    void ask('translate')
  }, [item.autoTranslate])
  async function play(value: string) {
    if (reading) {
      api.stopSpeech()
      return
    }
    read(value)
    notify('')
    try {
      await api.speak(value)
    } catch {
      notify(t('朗读失败，请检查系统音色。'))
    } finally {
      read('')
    }
  }
  function select(next: View) {
    const keep = next === 'translate' || next === 'summary' || next === 'chat'
    api.panel(keep ? 'keep-on-scroll' : 'dismiss-on-scroll', id)
    notify('')
    edit(false)
    show(next)
  }
  async function lookup() {
    select('lookup')
    if (entry || lookingUp) return
    setLookingUp(true)
    try {
      const r = await request({ op: 'lookup', text })
      setEntry(r.entry)
      if (r.answer) setAnswers((prev) => ({ ...prev, explain: r.answer }))
    } catch (e) {
      notify((e as Error).message)
    } finally {
      setLookingUp(false)
    }
  }
  async function ask(target: Result) {
    select(target === 'explain' ? 'lookup' : target)
    if (busy[target] || answers[target]) return
    const task = target === 'translate' ? (kind === 'zh' ? 'en' : 'zh') : target
    wait((prev) => ({ ...prev, [target]: true }))
    report((prev) => ({ ...prev, [target]: '' }))
    try {
      const r = await request({ op: 'ai', task, text })
      setAnswers((prev) => ({ ...prev, [target]: r.answer }))
    } catch (e) {
      report((prev) => ({ ...prev, [target]: (e as Error).message }))
    } finally {
      wait((prev) => ({ ...prev, [target]: false }))
    }
  }
  async function bookmark() {
    const front = kind === 'zh' ? answers.translate : text
    const back =
      kind === 'zh'
        ? text
        : view === 'translate'
          ? answers.translate
          : note.trim() || meaning || answers.explain
    if (!front) {
      notify(t('请先翻译成英文，再收藏双语句子。'))
      return
    }
    if (!back) {
      edit(true)
      return
    }
    try {
      await request({ op: 'save', item: { front, back, kind: word ? 'word' : 'sentence' } })
      save(true)
      edit(false)
      notify(t('已加入单词本'))
    } catch (e) {
      notify((e as Error).message)
    }
  }
  const audio = (value: string, label = t('朗读')) => (
    <Icon label={reading === value ? t('停止朗读') : label} onClick={() => play(value)}>
      {reading === value ? <Square size={14} /> : <Volume2 />}
    </Icon>
  )
  const speak = audio(text)
  const star = (
    <Icon
      label={saved ? t('已收藏') : t('加入单词本')}
      active={saved}
      onClick={() => (saved ? notify(t('已在单词本中')) : bookmark())}
    >
      <Bookmark fill={saved ? 'currentColor' : 'none'} />
    </Icon>
  )
  const close = (
    <Icon label={t('关闭')} onClick={() => api.panel('close', id)}>
      <X />
    </Icon>
  )
  const compact = !expanded && !item.preview && !editing && !message
  const target = view === 'translate' || view === 'summary' ? view : undefined
  const showPanes = !!target || view === 'chat'
  const error = errors[target ?? 'explain']
  return (
    <div
      className={[
        'selectionWrap',
        compact ? 'compact' : '',
        mode !== 'auto' ? 'sized' : '',
        pinned ? 'pinned' : '',
        expanded ? 'expanded' : '',
      ].join(' ')}
      style={showPanes && mode === 'auto' ? { width: item.readingWidth } : undefined}
      ref={body}
    >
      <section className="bubblePanel">
        <div
          className="row selectionBar"
          role="toolbar"
          aria-label={t('划词菜单')}
          {...toolbarDrag}
        >
          {word && (
            <Icon
              label={language === 'en' ? t('查询') : t('查词')}
              active={view === 'lookup'}
              onClick={() => void lookup()}
            >
              <BookOpen />
            </Icon>
          )}
          <button
            aria-label={t('翻译')} aria-pressed={view === 'translate'}
            title={t('发送所选文本至 Codex')}
            onClick={() => void ask('translate')}
          >
            <Languages size={16} />
            <span>{t('翻译')}</span>
          </button>
          <button
            aria-label={t('总结')} aria-pressed={view === 'summary'}
            title={t('发送所选文本至 Codex')}
            onClick={() => void ask('summary')}
          >
            <ListCollapse size={16} />
            <span>{t('总结')}</span>
          </button>
          <button aria-label={t('对话')} aria-pressed={view === 'chat'} onClick={() => select('chat')}>
            <MessagesSquare size={16} />
            <span>{t('对话')}</span>
          </button>
          <div className="grow" title={t('拖动浮窗')} />
          {expanded && (
            <Icon
              label={mode === 'reader' ? t('还原窗口') : t('展开阅读')}
              onClick={() => setLayout(mode === 'reader' ? (hasSize ? 'saved' : 'auto') : 'reader')}
            >
              {mode === 'reader' ? <Minimize2 /> : <Maximize2 />}
            </Icon>
          )}
          <Icon
            label={pinned ? t('取消固定') : t('固定浮窗')}
            active={pinned}
            onClick={() => {
              api.panel(pinned ? 'unpin' : 'pin', id)
              pin(!pinned)
            }}
          >
            <Pin fill={pinned ? 'currentColor' : 'none'} />
          </Icon>
          {close}
        </div>
        {view === 'menu' && !item.preview && expanded && <div className="selectedPassage">{text}</div>}
        {view === 'menu' && item.preview && (
          <div className="row wordPreview">
            <button className="sense" onClick={() => void lookup()}>
              <b>{text}</b> {meaning || t('离线词典中未找到此词。')}
            </button>
            {speak}
            {star}
          </div>
        )}
        <div className="selectionPanes" data-view={view} data-source={kind} hidden={!showPanes}>
          {showPanes && (
            <div className="selectionPair">
              <div className="row">
                <span>{kind === 'zh' ? t('中文') : t('英语')}</span>
                <div className="grow" />
                {speak}
                <CopyText text={text} onError={notify} />
              </div>
              <div className="selectionSource">{text}</div>
            </div>
          )}
          {target && (
            <div className="selectionPair target">
              {busy[target] ? (
                <div className="row" role="status">
                  <Busy />
                  {target === 'summary' ? t('正在总结…') : t('正在翻译…')}
                </div>
              ) : answers[target] ? (
                <>
                  <div className="row">
                    <span>
                      {target === 'summary' ? t('摘要') : kind === 'zh' ? t('英语') : t('中文')}
                    </span>
                    <div className="grow" />
                    {target === 'translate' && star}
                    {audio(answers[target], target === 'summary' ? t('朗读') : t('朗读译文'))}
                    <CopyText text={answers[target]} onError={notify} />
                  </div>
                  <div className="selectionAnswer" data-task={target}>
                    {answers[target]}
                  </div>
                </>
              ) : (
                error && (
                  <button className="selectionAction" onClick={() => void ask(target)}>
                    {t('重试')}
                  </button>
                )
              )}
            </div>
          )}
          <SelectionChat text={text} visible={view === 'chat'} />
        </div>
        {view === 'lookup' && lookingUp && <Busy />}
        {view === 'lookup' && !lookingUp && (
          <>
            <div className="row wordHeading">
              <strong>{text}</strong>
              <div className="grow" />
              {speak}
              {star}
            </div>
            {entry?.phonetic && <span className="ipa">/{entry.phonetic}/</span>}
            <div className="sense">{meaning || t('离线词典中未找到此词。')}</div>
            <div className="row selectionBottom">
              {!answers.explain && (
                <button
                  disabled={busy.explain}
                  className="selectionAction"
                  title={t('发送所选文本至 Codex')}
                  onClick={() => void ask('explain')}
                >
                  {busy.explain ? <Busy /> : <Sparkles size={15} />}
                  {busy.explain ? t('处理中…') : t('AI 讲解')}
                </button>
              )}
              <div className="grow" />
              <button onClick={() => api.panel('detail', id)}>
                {t('打开词典')} <ArrowUpRight size={14} />
              </button>
            </div>
            {answers.explain && (
              <div className="selectionAnswer">
                {answers.explain}
                <div className="row">
                  <div className="grow" />
                  <CopyText text={answers.explain} onError={notify} />
                </div>
              </div>
            )}
          </>
        )}
        {error && (target || view === 'lookup') && (
          <div className="helperMessage" role="alert">
            {localize(error)}
          </div>
        )}
        {editing && (
          <div className="row manual">
            <input
              autoFocus
              placeholder={t('输入中文释义或笔记')}
              maxLength={500}
              value={note}
              onChange={(e) => write(e.target.value)}
            />
            <button disabled={!note.trim()} onClick={bookmark}>
              <Check size={16} />
              {t('收藏')}
            </button>
          </div>
        )}
        {message && (
          <div className="helperMessage" role="status">
            {localize(message)}
          </div>
        )}
      </section>
      <PanelEdges
        id={id}
        onResize={manualResize}
        onReset={() => {
          api.panel('reset', id)
          remember(false)
          setLayout('auto')
        }}
      />
    </div>
  )
}
export function SelectionPanel() {
  const [item, show] = useState<SelectionPayload | null>(null)
  useEffect(() => {
    document.documentElement.classList.add('selectionRoot')
    const off = api.listenSelection(show)
    api.panel('ready', 0)
    return off
  }, [])
  return item ? <SelectionView key={item.id} item={item} /> : null
}
