import { ImagePrefs } from './image-prefs'
import { imageDefaults, type ImageSettings } from '../desktop/image-settings'
import { DailyPrefs } from './daily-prefs'
import { dailyDefaults, type DailySettings } from '../desktop/daily-settings'
import type { Language } from '../desktop/language'
import { LanguageContext, useLanguage } from './language'
import React, { useEffect, useRef, useState } from 'react'
import { AIPrefs } from './ai-prefs'
import { defaultsAI, type AIInfo, type AISettings } from '../desktop/ai-settings'
import { AssistantPrefs } from './selection'
import { selectionDefaults, type SelectionInfo } from '../desktop/selection'
import {
  Image as ImageIcon,
  Globe2,
  Sunrise,
  Sparkles,
  MousePointer2,
  Keyboard,
  Pencil,
  RotateCcw,
  X,
  Settings2,
  Volume2,
} from 'lucide-react'
import { defaults, type VoiceSettings } from '../desktop/voice'
import { PronunciationPanel } from './pronunciation'
import { api, Icon } from './shared'
import { defaultKey, displayKey, validKey, type Shortcut } from '../desktop/shortcut'

type SettingsProps = {
  current: Shortcut
  close: () => void
  apply: (shortcut: Shortcut, language: Language) => void
}

export function Settings(props: SettingsProps) {
  const { language } = useLanguage()
  const [draft, changeLanguage] = useState(language)
  return (
    <LanguageContext.Provider value={draft}>
      <SettingsForm {...props} originalLanguage={language} changeLanguage={changeLanguage} />
    </LanguageContext.Provider>
  )
}

function SettingsForm({
  current,
  close,
  apply,
  originalLanguage,
  changeLanguage,
}: SettingsProps & {
  originalLanguage: Language
  changeLanguage: (value: Language) => void
}) {
  const { t, language, message: localize } = useLanguage()
  const languageChanged = language !== originalLanguage
  const [tab, choose] = useState<'key' | 'voice' | 'selection' | 'ai' | 'daily' | 'images'>('key')
  const [images, setImages] = useState<ImageSettings>()
  const [imageChanged, markImages] = useState(false)
  const [imageError, warnImages] = useState('')
  function editImages(value: ImageSettings) {
    setImages(value)
    markImages(true)
    warnImages('')
  }
  useEffect(() => {
    if (tab !== 'images' || images) return
    let active = true
    api
      .imageSettings()
      .then((value) => {
        if (active) {
          setImages(value)
          warnImages('')
        }
      })
      .catch(() => {
        if (active) warnImages(t('无法读取图片翻译设置，请重试。'))
      })
    return () => {
      active = false
    }
  }, [tab, images])
  const [daily, setDaily] = useState<DailySettings>()
  const [dailyChanged, markDaily] = useState(false)
  const [dailyError, dailyWarn] = useState('')
  function editDaily(next: DailySettings) {
    setDaily(next)
    markDaily(true)
    dailyWarn('')
  }
  useEffect(() => {
    if (tab !== 'daily' || daily) return
    let active = true
    api
      .dailySettings()
      .then((value) => {
        if (active) {
          setDaily(value)
          dailyWarn('')
        }
      })
      .catch(() => {
        if (active) dailyWarn(t('无法读取每日英语设置，请重试。'))
      })
    return () => {
      active = false
    }
  }, [tab, daily])
  const [ai, setAI] = useState<AIInfo>()
  const [aiChanged, markAI] = useState(false)
  const [aiError, aiWarn] = useState('')
  function editAI(prefs: AISettings) {
    setAI((prev) => prev && { ...prev, prefs })
    markAI(true)
    aiWarn('')
  }
  useEffect(() => {
    if (tab === 'ai' && !ai)
      api
        .aiSettings()
        .then(setAI)
        .catch(() => aiWarn(t('无法读取 AI 设置，请稍后重试。')))
  }, [tab, ai])
  const voiceTab = tab === 'voice'
  const [assistant, load] = useState<SelectionInfo>()
  const [modified, markSelection] = useState(false)
  const refresh = (open = false) =>
    api
      .selectionInfo(open)
      .then((info) => load((prev) => (prev ? { ...info, prefs: prev.prefs } : info)))
      .catch(() => warn(t('无法读取划词助手状态。')))
  useEffect(() => {
    void refresh()
    const onFocus = () => {
      void refresh()
    }
    window.addEventListener('focus', onFocus)
    return () => window.removeEventListener('focus', onFocus)
  }, [])
  const [voice, setVoice] = useState<VoiceSettings>()
  const [dirty, mark] = useState(false)
  const [voiceError, voiceWarn] = useState('')
  const ref = useRef<HTMLDialogElement>(null)
  const [key, setKey] = useState(current.accelerator || defaultKey)
  const [enabled, enable] = useState(!!current.accelerator)
  const [recording, record] = useState(false)
  const [error, warn] = useState('')
  const [pending, wait] = useState(false)
  const conflict = enabled && !current.registered && key === current.accelerator
  useEffect(() => {
    const element = ref.current!
    element.showModal()
    api
      .pronunciation()
      .then(setVoice)
      .catch(() => voiceWarn(t('无法获取本机语音，请关闭设置后重试。')))
    return () => element.close()
  }, [])
  function capture(e: React.KeyboardEvent) {
    if (!recording || e.key === 'Tab') return
    e.preventDefault()
    e.stopPropagation()
    if (e.key === 'Escape') {
      record(false)
      warn('')
      return
    }
    if (['Alt', 'Meta', 'Control', 'Shift'].includes(e.key) || e.repeat) return
    const code = e.code.replace(/^(Key|Digit)/, '')
    const next = [
      e.ctrlKey && 'Control',
      e.altKey && 'Alt',
      e.shiftKey && 'Shift',
      e.metaKey && 'Command',
      code,
    ]
      .filter(Boolean)
      .join('+')
    if (!validKey(next)) {
      warn(t('请使用 ⌥、⌃ 或 ⇧⌘ 配合字母、数字或空格，避开系统常用快捷键。'))
      return
    }
    warn('')
    setKey(next)
    record(false)
  }
  async function save() {
    wait(true)
    const next = enabled ? key : ''
    const changed = next !== current.accelerator || (tab === 'key' && conflict && !languageChanged)
    try {
      apply(
        await api.saveSettings(
          changed ? next : undefined,
          dirty ? voice?.current : undefined,
          modified ? assistant?.prefs : undefined,
          aiChanged ? ai?.prefs : undefined,
          languageChanged ? language : undefined,
          dailyChanged ? daily : undefined,
          imageChanged ? images : undefined,
        ),
        language,
      )
    } catch (e) {
      const message = String(e).split('Error: ').pop()!
      if (
        message.includes('图片翻译') ||
        (imageChanged && !changed && !aiChanged && !dailyChanged && !dirty && !modified)
      ) {
        choose('images')
        warnImages(localize(message))
      } else if (
        message.includes('每日英语') ||
        (dailyChanged && !changed && !aiChanged && !dirty && !modified)
      ) {
        choose('daily')
        dailyWarn(localize(message))
      } else if (message.includes('AI 设置') || (!changed && aiChanged && !dirty && !modified)) {
        choose('ai')
        aiWarn(localize(message))
      } else if (changed) {
        choose('key')
        warn(localize(message))
      } else {
        choose('voice')
        voiceWarn(localize(message))
      }
      wait(false)
    }
  }
  return (
    <dialog
      lang={language}
      ref={ref}
      className={
        tab === 'ai' || tab === 'daily' || tab === 'images' ? 'settings wideSettings' : 'settings'
      }
      aria-labelledby="settings-title"
      onCancel={(e) => {
        e.preventDefault()
        if (!pending) close()
      }}
    >
      <div className="row">
        <Settings2 size={20} />
        <h3 id="settings-title">{t('设置')}</h3>
        <div className="grow" />
        <label className="languagePicker" title={t('界面语言')}>
          <Globe2 size={15} />
          <select
            aria-label={t('界面语言')}
            value={language}
            disabled={pending}
            onChange={(e) => changeLanguage(e.target.value as Language)}
          >
            <option lang="en" value="en">
              English
            </option>
            <option lang="zh-CN" value="zh-CN">
              简体中文
            </option>
          </select>
        </label>
        <Icon
          label={t('关闭设置')}
          onClick={() => {
            if (!pending) close()
          }}
        >
          <X />
        </Icon>
      </div>
      <div className="prefsTabs">
        <button aria-pressed={tab === 'key'} onClick={() => choose('key')}>
          <Keyboard size={16} />
          {t('快捷键')}
        </button>
        <button aria-pressed={voiceTab} onClick={() => choose('voice')}>
          <Volume2 size={16} />
          {t('发音')}
        </button>
        <button aria-pressed={tab === 'selection'} onClick={() => choose('selection')}>
          <MousePointer2 size={16} />
          {t('划词助手')}
        </button>
        <button aria-pressed={tab === 'ai'} onClick={() => choose('ai')}>
          <Sparkles size={16} />
          {t('AI 设置')}
        </button>
        <button aria-pressed={tab === 'daily'} onClick={() => choose('daily')}>
          <Sunrise size={16} />
          {t('每日英语')}
        </button>
        <button aria-pressed={tab === 'images'} onClick={() => choose('images')}>
          <ImageIcon size={16} />
          {t('图片翻译')}
        </button>
      </div>
      {tab === 'images' ? (
        <>
          {images && <ImagePrefs prefs={images} edit={editImages} />}
          {imageError && <div role="alert">{imageError}</div>}
        </>
      ) : tab === 'daily' ? (
        <>
          {daily ? (
            <DailyPrefs prefs={daily} edit={editDaily} />
          ) : (
            !dailyError && <p>{t('正在读取每日英语设置…')}</p>
          )}
          {dailyError && <div role="alert">{dailyError}</div>}
        </>
      ) : tab === 'ai' ? (
        <>
          {ai ? <AIPrefs info={ai} edit={editAI} /> : !aiError && <p>{t('正在读取本机模型…')}</p>}
          {aiError && <div role="alert">{aiError}</div>}
        </>
      ) : tab === 'selection' ? (
        assistant ? (
          <AssistantPrefs
            info={assistant}
            refresh={refresh}
            edit={(prefs) => {
              load({ ...assistant, prefs })
              markSelection(true)
            }}
          />
        ) : (
          <p>{error || t('正在检查权限…')}</p>
        )
      ) : voiceTab ? (
        <>
          {voice ? (
            <PronunciationPanel
              settings={voice}
              update={(value) => {
                setVoice({ ...voice, current: value })
                mark(true)
                voiceWarn('')
              }}
            />
          ) : (
            !voiceError && <p>{t('正在读取 macOS 语音…')}</p>
          )}
          {voiceError && <div role="alert">{voiceError}</div>}
        </>
      ) : (
        <>
          <div className="settingCard">
            <div className="row">
              <b>{t('全局快捷查词')}</b>
              <div className="grow" />
              <input
                aria-label={t('启用全局快捷查词')}
                type="checkbox"
                role="switch"
                checked={enabled}
                disabled={pending}
                onChange={(e) => {
                  enable(e.target.checked)
                  record(false)
                  warn('')
                }}
              />
            </div>
            <p className="muted">
              {enabled
                ? t('在其他应用中也能快速打开查词浮窗。')
                : t('全局快捷键已关闭，仍可在应用内按 ⌘ K 查词。')}
            </p>
            {enabled && (
              <button
                type="button"
                className={'recorder ' + (recording ? 'recording' : '')}
                disabled={pending}
                onClick={() => {
                  record(!recording)
                  warn('')
                }}
                onKeyDown={capture}
                onBlur={() => record(false)}
              >
                {recording ? (
                  t('请按下组合键，Esc 取消')
                ) : (
                  <>
                    <span>{displayKey(key)}</span>
                    <div className="grow" />
                    <Pencil size={14} />
                    {t('更改快捷键')}
                  </>
                )}
              </button>
            )}
            {(error || conflict) && (
              <div role="alert">{error || t('当前组合键未能注册。请更改快捷键或重试。')}</div>
            )}
          </div>
          <h4>{t('应用内快捷键')}</h4>
          {[
            [t('快捷查词'), '⌘ K'],
            [t('返回主窗口'), '⌘ 1'],
            [t('提交翻译'), '⌘ ↵'],
            [t('收起查词浮窗'), 'Esc'],
            [t('打开设置'), '⌘ ,'],
          ].map(([label, key]) => (
            <div key={label} className="row fixedKey">
              {label}
              <div className="grow" />
              <kbd>{key}</kbd>
            </div>
          ))}
        </>
      )}
      <div className="row settingsFooter">
        <button
          className="plain"
          disabled={pending}
          onClick={() => {
            if (tab === 'images') {
              editImages({ ...imageDefaults })
              return
            }
            if (tab === 'daily') {
              editDaily(dailyDefaults())
              return
            }
            if (tab === 'ai') {
              if (ai) editAI(defaultsAI(ai.models))
              return
            }
            if (tab === 'selection' && assistant) {
              load({ ...assistant, prefs: { ...selectionDefaults } })
              markSelection(true)
              return
            }
            if (voiceTab) {
              if (voice) {
                api.stopSpeech()
                setVoice({ ...voice, current: defaults(voice.options) })
                mark(true)
                voiceWarn('')
              }
              return
            }
            enable(true)
            setKey(defaultKey)
            record(false)
            warn('')
          }}
        >
          <RotateCcw size={14} />
          {t('恢复默认')}
        </button>
        <div className="grow" />
        <button className="soft" disabled={pending} onClick={close}>
          {t('取消')}
        </button>
        <button className="primary" disabled={pending || recording} onClick={save}>
          {tab === 'key' && conflict && !languageChanged ? t('重试') : t('保存')}
        </button>
      </div>
    </dialog>
  )
}
