import { useLanguage } from './language'
import React, { useEffect, useState } from 'react'
import { Volume2, Square } from 'lucide-react'
import { api } from './shared'
import { accents, type Pronunciation, type VoiceSettings } from '../desktop/voice'

const sample = 'Could you bring me a glass of water?'

export function PronunciationPanel({
  settings,
  update,
}: {
  settings: VoiceSettings
  update: (value: Pronunciation) => void
}) {
  const { t } = useLanguage()

  const { options, current } = settings
  const { accent, voices, rate } = current
  const available = options[accent]
  const [playing, play] = useState(false)
  const [error, warn] = useState('')
  useEffect(
    () => () => {
      api.stopSpeech()
    },
    [],
  )
  function edit(changes: Partial<Pronunciation>) {
    if (playing) api.stopSpeech()
    warn('')
    update({ ...current, ...changes })
  }
  async function listen() {
    if (playing) {
      api.stopSpeech()
      return
    }
    play(true)
    warn('')
    try {
      await api.speak(sample, current)
    } catch {
      warn(t('试听失败，请重新选择音色，或检查系统语音是否已安装。'))
    } finally {
      play(false)
    }
  }
  return (
    <section className="pronunciation">
      <div className="row">
        <b>{t('英语口音')}</b>
        <div className="grow" />
        <div className="accents">
          {accents.map((locale) => (
            <button
              key={locale}
              aria-pressed={accent === locale}
              disabled={!options[locale].length}
              onClick={() => edit({ accent: locale })}
            >
              {locale === 'en_US' ? t('美音') : t('英音')}
            </button>
          ))}
        </div>
      </div>
      <div className="row voiceRow">
        <label htmlFor="speaker">{t('系统音色')}</label>
        <div className="grow" />
        <select
          id="speaker"
          value={voices[accent]}
          disabled={!available.length}
          onChange={(e) => edit({ voices: { ...voices, [accent]: e.target.value } })}
        >
          {!available.length && <option>{t('未安装')}</option>}
          {available.map((name) => (
            <option key={name} value={name}>
              {name}
            </option>
          ))}
        </select>
      </div>
      <p className="muted">
        {available.length === 1 ? t('此口音仅安装了一个音色。') : t('音色来自本机。')}
        {t('可在 macOS「系统设置 → 辅助功能」中添加语音，重新打开设置后生效。')}
      </p>
      <div className="row">
        <label htmlFor="rate">{t('语速')}</label>
        <div className="grow" />
        <output htmlFor="rate">{rate.toFixed(2)}×</output>
      </div>
      <input
        type="range"
        id="rate"
        min="0.5"
        max="1.5"
        step="0.05"
        value={rate}
        aria-valuetext={rate.toFixed(2) + t(' 倍速')}
        onChange={(e) => edit({ rate: Number(e.target.value) })}
      />
      <div className="row muted speedLabels">
        <span>0.5×</span>
        <span>1.0×</span>
        <span>1.5×</span>
      </div>
      <div className="sample settingCard">
        <div className="row">
          <b>{t('发音试听')}</b>
          <div className="grow" />
          <button className="soft" disabled={!available.length} onClick={listen}>
            {playing ? <Square size={14} fill="currentColor" /> : <Volume2 size={16} />}
            {playing ? t('停止') : t('试听')}
          </button>
        </div>
        <p>{sample}</p>
      </div>
      {error && <div role="alert">{error}</div>}
    </section>
  )
}
