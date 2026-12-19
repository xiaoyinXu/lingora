import React, { useEffect, useRef, useState } from 'react'
import { createRoot } from 'react-dom/client'
import {
  BookA,
  BookMarked,
  CalendarDays,
  History,
  Languages,
  MessageCircle,
  UserRound,
  Settings2,
  RotateCcw,
  Search,
} from 'lucide-react'
import { UI, api, request } from './shared'
import { Today, Records, Review, queue } from './learning'
import { Lookup } from './lookup'
import { Translate, Tutor } from './ai'
import type { Snapshot } from '../desktop/store'
import { SelectionPanel } from './selection'
import { Settings } from './settings'
import { displayKey, defaultKey, type Shortcut } from '../desktop/shortcut'
import './style.css'
const quick = location.hash === '#quick'
const routes = [
  ['today', '今日学习', CalendarDays],
  ['dict', '查词', BookA],
  ['translate', '中英翻译', Languages],
  ['chat', 'AI 对话', MessageCircle],
  ['book', '单词本', BookMarked],
  ['review', '间隔复习', RotateCcw],
  ['history', '学习历史', History],
] as const
function App() {
  const [data, setData] = useState<Snapshot>()
  const [now, tick] = useState(Date.now)
  const [shortcut, setShortcut] = useState<Shortcut>({ accelerator: defaultKey, registered: false })
  const [settings, openSettings] = useState(false)
  const { registered, accelerator } = shortcut
  const [page, go] = useState({ route: 'today', text: '', id: 0 })
  const { route, text, id } = page
  const [toast, setToast] = useState('')
  const timer = useRef<number>(0)
  const content = useRef<HTMLElement>(null)
  function notify(s: string) {
    clearTimeout(timer.current)
    setToast(s)
    timer.current = window.setTimeout(() => setToast(''), 2300)
  }
  function navigate(route: string, text = '') {
    setToast('')
    go((p) => ({ route, text, id: p.id + 1 }))
    content.current?.scrollTo(0, 0)
  }
  useEffect(() => {
    const refresh = () =>
      request({ op: 'state' })
        .then((r) => {
          setData(r.state)
          tick(Date.now())
        })
        .catch((e) => setToast(e.message))
    const off = api.listen((event) => {
      if (event === 'settings') openSettings(true)
      else if (event.startsWith('translate:')) navigate('translate', event.slice(10))
      else if (event.startsWith('lookup:')) navigate('dict', event.slice(7))
      else refresh()
    })
    refresh()
    api.shortcut().then(setShortcut)
    const interval = setInterval(refresh, 30000)
    window.addEventListener('focus', refresh)
    function key(e: KeyboardEvent) {
      if (quick && e.key === 'Escape') api.window('hide')
    }
    window.addEventListener('keydown', key)
    return () => {
      off()
      clearInterval(interval)
      window.removeEventListener('focus', refresh)
      window.removeEventListener('keydown', key)
    }
  }, [])
  if (!data) return <p className="empty">{toast || '正在打开语屿…'}</p>
  const due = queue(data.saved, now).length
  return (
    <UI.Provider value={{ data, now, navigate, notify }}>
      {quick ? (
        <Lookup quick key={id} initial={text} />
      ) : (
        <div className="shell">
          <aside>
            <div className="brand">
              <svg width="36" height="36" viewBox="0 0 36 36">
                <rect width="36" height="36" rx="11" fill="#187967" />
                <circle fill="#ffcd8b" cx="23" cy="10" r="3.2" />
                <path fill="#e8fff3" d="M6 21Q12 20 16 9Q18 18 27 20Q16 18 13 22Z" />
                <path
                  d="M6 25c8 5 13-6 23-1"
                  fill="none"
                  stroke="#d5ffef"
                  strokeWidth="2.2"
                  strokeLinecap="round"
                />
              </svg>
              Lingora
            </div>
            <nav>
              {routes.map(([key, label, Icon], index) => (
                <React.Fragment key={key}>
                  {index === 4 && <div className="group">我的学习</div>}
                  <button className={key === route ? 'chosen' : ''} onClick={() => navigate(key)}>
                    <Icon size={18} />
                    {label}
                    {key === 'review' && !!due && <small>{due}</small>}
                  </button>
                </React.Fragment>
              ))}
            </nav>
            <div className="grow" />
            <button
              className="shortcut"
              title={registered ? '全局快捷键已注册' : '全局快捷键不可用，使用应用内快捷键'}
              onClick={() => api.window('quick')}
            >
              <Search size={16} />
              快捷查词
              <span className="grow" />
              <kbd>{registered ? displayKey(accelerator) : '⌘ K'}</kbd>
            </button>
            <div className="profile">
              <div className="avatar">
                <UserRound size={18} />
              </div>
              <div>
                <b>个人空间</b>
                <span>
                  <i />
                  本地词典已就绪
                </span>
              </div>
              <button
                className="icon gear"
                aria-label="设置"
                title="设置 (⌘ ,)"
                onClick={() => openSettings(true)}
              >
                <Settings2 />
              </button>
            </div>
          </aside>
          <main ref={content}>
            <div className="drag" />
            <article key={id}>
              {route === 'today' ? (
                <Today />
              ) : route === 'dict' ? (
                <>
                  <div className="row title">
                    <h1>查词</h1>
                    <div className="grow" />
                    <span className="date">
                      <i /> ECDICT · 离线词典
                    </span>
                  </div>
                  <Lookup initial={text} />
                </>
              ) : route === 'translate' ? (
                <Translate initial={text} />
              ) : route === 'chat' ? (
                <Tutor />
              ) : route === 'review' ? (
                <Review />
              ) : (
                <Records book={route === 'book'} />
              )}
            </article>
          </main>
        </div>
      )}
      {settings && !quick && (
        <Settings
          current={shortcut}
          close={() => openSettings(false)}
          apply={(value) => {
            setShortcut(value)
            openSettings(false)
            notify('设置已保存')
          }}
        />
      )}
      {toast && (
        <div role="status" className="toast">
          {toast}
        </div>
      )}
    </UI.Provider>
  )
}
createRoot(document.getElementById('root')!).render(
  location.hash === '#selection' ? <SelectionPanel /> : <App />,
)
