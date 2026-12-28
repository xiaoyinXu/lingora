import { useImage } from './image'
import { translationTarget } from '../desktop/translation'
import { useLanguage } from './language'
import React, { useEffect, useRef, useState } from 'react'
import {
  TextSearch,
  ArrowLeftRight,
  ArrowUp,
  Languages,
  MessagesSquare,
  Plus,
  Sparkles,
  X,
} from 'lucide-react'
import { Busy, CopyText, Icon, request, Save, Speak, useUI } from './shared'
import type { Reply } from '../desktop/store'
export function Translate({ initial }: { initial: string }) {
  const { t, message: localize } = useLanguage()

  const [text, input] = useState(initial)
  const [direction, setDirection] = useState<'auto' | 'en' | 'zh'>('auto')
  const [busy, setBusy] = useState(false)
  const [result, setResult] = useState<Reply>()
  const [error, setError] = useState('')
  const target = direction === 'auto' ? (result?.target ?? translationTarget(text)) : direction
  const source = target === 'en' ? t('中文') : t('英语')
  const dest = target === 'en' ? t('英语') : t('中文')
  const [grammar, analyze] = useState(false)
  function clear() {
    setResult(undefined)
    analyze(false)
    setError('')
  }
  const image = useImage(busy, (value) => {
    input(value)
    clear()
  })
  const locked = busy || image.busy
  async function translate(grammarMode = false) {
    if ((!text.trim() && (grammarMode || !image.jpeg)) || locked) return
    setBusy(true)
    analyze(grammarMode)
    setError('')
    setResult(undefined)
    try {
      const reply =
        image.jpeg && !grammarMode
          ? await request({ op: 'vision', scope: 'translate', jpeg: image.jpeg, target: direction })
          : await request({ op: 'ai', task: grammarMode ? 'grammar' : target, text })
      if (reply.source) input(reply.source)
      setResult(reply)
    } catch (e) {
      setError((e as Error).message)
    } finally {
      setBusy(false)
    }
  }
  const answer = result?.answer
  return (
    <>
      <div className="row title">
        <h1>{t('中英翻译')}</h1>
        <div className="grow" />
        <span className="date">
          <Sparkles size={16} /> Codex
        </span>
      </div>
      <div className="panel translate imageInput" {...image.handlers}>
        <div className="row languages">
          <select
            aria-label={t('原文语言')}
            value={direction}
            disabled={locked}
            onChange={(e) => {
              setDirection(e.target.value as typeof direction)
              clear()
            }}
          >
            <option value="auto">
              {t('自动检测')}
              {text ? ' · ' + source : ''}
            </option>
            <option value="en">{t('中文')}</option>
            <option value="zh">{t('英语')}</option>
          </select>
          {!grammar && (
            <Icon
              label={t('交换语言')}
              onClick={() => {
                if (!locked) {
                  setDirection(target === 'en' ? 'zh' : 'en')
                  if (answer) {
                    image.clear()
                    input(answer)
                  }
                  clear()
                }
              }}
            >
              <ArrowLeftRight />
            </Icon>
          )}
          <b>{grammar ? t('语法分析') : dest}</b>
        </div>
        <div className="editors">
          <section>
            {image.preview}
            <textarea
              autoFocus
              value={text}
              maxLength={5000}
              readOnly={locked}
              placeholder={t('输入或粘贴要翻译的内容…')}
              onChange={(e) => {
                image.clear()
                input(e.target.value)
                clear()
              }}
              onKeyDown={(e) => {
                if ((e.metaKey || e.ctrlKey) && e.key === 'Enter') translate()
              }}
            />
            <div className="row">
              {image.button}
              {text && (
                <>
                  <Speak text={text} />
                  <Icon
                    label={t('清空')}
                    onClick={() => {
                      if (!locked) {
                        image.clear()
                        input('')
                        clear()
                      }
                    }}
                  >
                    <X />
                  </Icon>
                </>
              )}
              <div className="grow" />
              <span className="muted">{text.length} / 5000</span>
            </div>
          </section>
          <section>
            <div className={grammar ? 'output grammarOutput' : 'output'}>
              {busy ? (
                <span className="row">
                  <Busy />
                  {grammar ? t('正在分析语法…') : t('正在翻译…')}
                </span>
              ) : (
                answer || <span className="muted">{t('译文')}</span>
              )}
            </div>
            {answer && (
              <div className="row">
                <Speak text={answer} />
                <CopyText text={answer} />
                {!grammar && (
                  <Save
                    front={target === 'en' ? answer : text.trim()}
                    back={target === 'en' ? text.trim() : answer}
                    kind="sentence"
                  />
                )}
                <div className="grow" />
                <span className="muted">{result.cached ? t('本地缓存') : 'Codex'}</span>
              </div>
            )}
          </section>
        </div>
      </div>
      {error && <div className="error">{localize(error)}</div>}
      <div className="row buttons">
        <span className="muted">
          {image.jpeg
            ? target === 'zh' && text
              ? t('翻译会发送图片，语法分析只发送文字。')
              : t('发送时将上传整张图片。')
            : t('未命中缓存时，原文会发送给 Codex。')}
        </span>
        <div className="grow" />
        {target === 'zh' && (
          <button
            className="soft"
            disabled={locked || !text.trim()}
            onClick={() => translate(true)}
          >
            <TextSearch size={17} />
            {t('语法分析')}
          </button>
        )}
        <button
          className="primary"
          onClick={() => translate()}
          disabled={locked || (!text.trim() && !image.jpeg)}
        >
          <Languages size={17} />
          {t('翻译　⌘ ↵')}
        </button>
      </div>
    </>
  )
}

export function Tutor() {
  const { t, message: localize } = useLanguage()

  const { data } = useUI()
  const [input, set] = useState('')
  const [pending, send] = useState('')
  const [error, setError] = useState('')
  const image = useImage(!!pending)
  const list = useRef<HTMLDivElement>(null)
  useEffect(() => {
    if (list.current) list.current.scrollTop = list.current.scrollHeight
  }, [data.chat.length, pending])
  async function submit() {
    const photo = image.image
    const question = input.trim()
    if ((!question && !photo) || pending || image.busy || image.noText) return
    send([photo?.text, question].filter(Boolean).join('\n\n') || t('请查看图片'))
    setError('')
    set('')
    try {
      await request(
        image.jpeg
          ? { op: 'vision', scope: 'chat', jpeg: image.jpeg, question }
          : photo
            ? { op: 'imageChat', text: photo.text, question }
            : { op: 'ai', task: 'chat', text: input },
      )
      image.clear()
    } catch (e) {
      setError((e as Error).message)
      set(input)
    } finally {
      send('')
    }
  }
  return (
    <div className="tutor imageInput" {...image.handlers}>
      <div className="row title">
        <h1>{t('AI 对话')}</h1>
        <div className="grow" />
        <button
          className="soft"
          disabled={!!pending || image.busy || !data.chat.length}
          onClick={() => {
            image.clear()
            request({ op: 'resetChat' })
            set('')
            setError('')
          }}
        >
          <Plus size={16} />
          {t('新对话')}
        </button>
      </div>
      <div className="chatList" ref={list}>
        <div className="intro">
          <MessagesSquare size={26} />
          <h2>Let’s talk.</h2>
          {t('用英语聊聊今天的事，我会帮你纠正表达。')}
        </div>
        {!data.chat.length && !pending && (
          <div className="chips">
            {[
              'How was your day?',
              'Let’s practice a job interview.',
              'I’d like to order coffee.',
            ].map((s) => (
              <button key={s} onClick={() => set(s)}>
                {s}
              </button>
            ))}
          </div>
        )}
        {data.chat.map((e) => (
          <React.Fragment key={e.id}>
            <div className="bubble me">{e.source}</div>
            <div className="bubble">
              {e.result}
              <div className="row">
                <Speak text={e.result} />
                <CopyText text={e.result} />
              </div>
            </div>
          </React.Fragment>
        ))}
        {pending && (
          <>
            <div className="bubble me">{pending}</div>
            <div className="bubble">
              <Busy />
            </div>
          </>
        )}
      </div>
      {error && <div className="error">{localize(error)}</div>}
      {!pending && image.preview}
      <div className="panel compose">
        {image.button}
        <textarea
          value={input}
          maxLength={5000}
          rows={2}
          autoFocus
          readOnly={!!pending}
          placeholder={
            image.image ? t('可直接发送翻译，或输入问题…') : t('输入消息，按 Enter 发送…')
          }
          onChange={(e) => set(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === 'Enter' && !e.shiftKey && !e.nativeEvent.isComposing) {
              e.preventDefault()
              submit()
            }
          }}
        />
        <button
          className="primary"
          aria-label={t('发送')}
          disabled={(!input.trim() && !image.image) || !!pending || image.busy || image.noText}
          onClick={submit}
        >
          <ArrowUp size={19} />
        </button>
      </div>
      <p className="muted center">{t('Codex 会收到当前消息及本次对话最近 6 轮内容。')}</p>
    </div>
  )
}
