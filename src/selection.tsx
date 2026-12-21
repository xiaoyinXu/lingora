import { useLanguage } from './language'
import React, { useEffect, useLayoutEffect, useRef, useState } from 'react'
import {
  ArrowUpRight,
  Bookmark,
  BookOpen,
  Check,
  Languages,
  MousePointer2,
  Sparkles,
  Volume2,
  X,
  Square,
  ShieldCheck,
} from 'lucide-react'
import { api, Busy, CopyText, Icon, request } from './shared'
import type { Entry } from '../desktop/store'
import type { SelectionInfo, SelectionPayload, SelectionSettings } from '../desktop/selection'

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
        <p className="muted">{t('划词只在本机处理。点击 AI 翻译或讲解才会发送所选文本。')}</p>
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
                smart: t('选中英文单词显示离线释义，选中句子或中文显示工具栏。'),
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

function SelectionView({ item }: { item: SelectionPayload }) {
  const { language, t, message: localize } = useLanguage()

  const { id, text, kind } = item
  const word = kind === 'word'
  const [expanded, expand] = useState(item.auto)
  const [entry, setEntry] = useState<Entry | undefined>(item.entry)
  const [answer, respond] = useState('')
  const [busy, wait] = useState(false)
  const [saved, save] = useState(item.saved)
  const [editing, edit] = useState(false)
  const [note, write] = useState('')
  const [message, notify] = useState('')
  const [reading, read] = useState(false)
  const body = useRef<HTMLDivElement>(null)
  useLayoutEffect(() => {
    api.panel('resize', id, body.current!.offsetHeight)
    const observer = new ResizeObserver(() => api.panel('resize', id, body.current!.offsetHeight))
    observer.observe(body.current!)
    return () => observer.disconnect()
  }, [id])
  useEffect(() => {
    if (item.readAloud && entry) void play(text)
  }, [entry])
  const meaning = entry?.translation || entry?.definition
  const task = word ? 'explain' : kind === 'zh' ? 'en' : 'zh'
  async function play(value: string) {
    if (reading) {
      api.stopSpeech()
      return
    }
    read(true)
    notify('')
    try {
      await api.speak(value)
    } catch {
      notify(t('朗读失败，请检查系统音色。'))
    } finally {
      read(false)
    }
  }
  async function lookup() {
    const r = await request({ op: 'lookup', text })
    setEntry(r.entry)
    respond(r.answer || '')
    expand(true)
  }
  async function ask() {
    wait(true)
    notify('')
    edit(false)
    try {
      const r = await request({ op: 'ai', task, text })
      respond(r.answer || '')
      expand(true)
    } catch (e) {
      notify((e as Error).message)
    } finally {
      wait(false)
    }
  }
  async function bookmark() {
    const front = kind === 'zh' ? answer : text
    const back = kind === 'zh' ? text : note.trim() || meaning || answer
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
  const speak = (
    <Icon label={reading ? t('停止朗读') : t('朗读')} onClick={() => play(text)}>
      {reading ? <Square size={14} /> : <Volume2 />}
    </Icon>
  )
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
  const ai = (
    <button disabled={busy} className="selectionAction" title={t('发送所选文本至 Codex')} onClick={ask}>
      {busy ? <Busy /> : word ? <Sparkles size={15} /> : <Languages size={16} />}
      {busy ? t('处理中…') : word ? t('AI 讲解') : kind === 'zh' ? t('AI 中译英') : t('AI 英译中')}
    </button>
  )
  return (
    <div className="selectionWrap" ref={body}>
      <section className="bubblePanel">
        {expanded && word ? (
          <>
            <div className="row">
              <strong>{text}</strong>
              <div className="grow" />
              {speak}
              {star}
              {close}
            </div>
            {entry?.phonetic && <span className="ipa">/{entry.phonetic}/</span>}
            <div className="sense">{meaning || t('离线词典中未找到此词。')}</div>
            <div className="row selectionBottom">
              {!answer && ai}
              <div className="grow" />
              <button onClick={() => api.panel('detail', id)}>
                {t('打开词典')} <ArrowUpRight size={14} />
              </button>
            </div>
          </>
        ) : (
          <div className="row selectionBar">
            <div className="miniBrand">
              <MousePointer2 size={15} />
              {t('语屿')}
            </div>
            {word ? (
              <button
                className="selectionAction"
                onClick={() => lookup().catch((e) => notify(e.message))}
              >
                <BookOpen size={16} />
                {language === 'en' ? t('查询') : t('查词')}
              </button>
            ) : (
              ai
            )}
            <div className="grow" />
            {speak}
            {(kind !== 'zh' || answer) && star}
            {close}
          </div>
        )}
        {answer && (
          <div className="selectionAnswer">
            {answer}
            <div className="row">
              {kind === 'zh' && <button onClick={() => play(answer)}>{t('朗读译文')}</button>}
              <div className="grow" />
              <CopyText text={answer} onError={notify} />
            </div>
          </div>
        )}
        {editing && (
          <div className="row manual">
            <input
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
