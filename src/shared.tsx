import { useLanguage } from './language'
import React, { createContext, useContext, useState } from 'react'
import { Bookmark, Volume2, Square, Copy, Check, LoaderCircle, Search, X } from 'lucide-react'
import type { Action, Bridge, Item, Snapshot } from '../desktop/store'
declare global {
  interface Window {
    lingora: Bridge
  }
}
export const api = window.lingora
export const UI = createContext<{
  data: Snapshot
  now: number
  navigate: (route: string, text?: string) => void
  notify: (s: string) => void
}>(null!)
export async function request(a: Action) {
  try {
    return await api.run(a)
  } catch (e) {
    throw new Error(String(e).split('Error: ').pop() || '操作失败，请重试。')
  }
}
export const useUI = () => useContext(UI)
export function Icon({
  label,
  children,
  onClick,
  active = false,
}: {
  label: string
  children: React.ReactNode
  onClick: () => void
  active?: boolean
}) {
  return (
    <button
      type="button"
      aria-label={label}
      title={label}
      className={'icon ' + (active ? 'active' : '')}
      onClick={onClick}
    >
      {children}
    </button>
  )
}
export function Save({ front, back, kind }: Item) {
  const { t } = useLanguage()

  const { data, notify } = useUI()
  const hit = data.saved.find((x) => x.front.toLowerCase() === front.toLowerCase())
  const toggle = async () => {
    try {
      if (hit) await request({ op: 'remove', id: hit.id })
      else await request({ op: 'save', item: { front, back, kind } })
      notify(hit ? t('已取消收藏') : t('已加入单词本'))
    } catch (e) {
      notify((e as Error).message)
    }
  }
  return (
    <Icon label={hit ? t('取消收藏') : t('加入单词本')} active={!!hit} onClick={toggle}>
      <Bookmark fill={hit ? 'currentColor' : 'none'} />
    </Icon>
  )
}
export function Speak({ text }: { text: string }) {
  const { t } = useLanguage()

  const { notify } = useUI()
  const [playing, setPlaying] = useState(false)
  async function read() {
    if (playing) {
      api.stopSpeech()
      return
    }
    setPlaying(true)
    try {
      await api.speak(text)
    } catch {
      notify(t('朗读失败，请在设置中检查发音音色。'))
    } finally {
      setPlaying(false)
    }
  }
  return (
    <Icon label={playing ? t('停止朗读') : t('朗读')} onClick={read} active={playing}>
      {playing ? <Square fill="currentColor" /> : <Volume2 />}
    </Icon>
  )
}
export function CopyText({ text, onError }: { text: string; onError?: (message: string) => void }) {
  const { t } = useLanguage()

  const [copied, set] = useState(false)
  const context = useUI()
  const notify = onError ?? context.notify
  return (
    <Icon
      label={t('复制')}
      onClick={async () => {
        try {
          if (location.hash === '#selection' && !document.hasFocus())
            await api.copySelectionText(text)
          else await navigator.clipboard.writeText(text)
          set(true)
          setTimeout(() => set(false), 1500)
        } catch {
          notify(t('复制失败，请选中文字后按 ⌘C。'))
        }
      }}
    >
      {copied ? <Check /> : <Copy />}
    </Icon>
  )
}
export function Busy() {
  return <LoaderCircle size={18} className="spin" />
}
export function Filter({ value, change }: { value: string; change: (v: string) => void }) {
  const { t } = useLanguage()

  return (
    <label className="filter">
      <Search size={16} />
      <input value={value} placeholder={t('搜索记录')} onChange={(e) => change(e.target.value)} />
      {value && (
        <Icon label={t('清空')} onClick={() => change('')}>
          <X />
        </Icon>
      )}
    </label>
  )
}
export const formatTime = (n: number, language: string) =>
  new Date(n).toLocaleString(language, {
    month: 'numeric',
    day: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
    hour12: false,
  })
export function Empty({ title, desc }: { title: string; desc?: string }) {
  return (
    <div className="empty">
      <b>{title}</b>
      {desc && <span>{desc}</span>}
    </div>
  )
}
