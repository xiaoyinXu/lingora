import React from 'react'
import { ScanText, Sparkles, WandSparkles, ShieldCheck, MessagesSquare, Check } from 'lucide-react'
import { engines, type ImageEngine, type ImageSettings } from '../desktop/image-settings'
import { useLanguage } from './language'

export function ImagePrefs({
  prefs,
  edit,
}: {
  prefs: ImageSettings
  edit: (value: ImageSettings) => void
}) {
  const { t } = useLanguage()
  const labels = { smart: t('智能选择'), apple: 'Apple Vision', gpt: 'GPT Vision' }
  const descriptions = {
    smart: t('清晰文字用 Apple Vision，复杂排版或识别不清时用 GPT Vision。'),
    apple: t('在本机提取文字，仅将文字发送给 Codex。'),
    gpt: t('把图片发送给 GPT，结合画面和排版理解内容。'),
  }
  const icons = { smart: WandSparkles, apple: ScanText, gpt: Sparkles }
  return (
    <section className="imagePrefs">
      <h3>{t('图片处理引擎')}</h3>
      <p>{t('适用于翻译、快捷查词和 AI 对话。')}</p>
      <div className="imageOptions" role="radiogroup" aria-label={t('图片处理引擎')}>
        {engines.map((engine) => {
          const Glyph = icons[engine]
          const active = engine === prefs.translation
          return (
            <label key={engine} className={active ? 'chosen' : ''}>
              <input
                name="imageEngine"
                type="radio"
                checked={active}
                value={engine}
                aria-label={labels[engine]}
                onChange={() => edit({ ...prefs, translation: engine })}
              />
              <Glyph size={21} />
              <div>
                <b>{labels[engine]}</b>
                <p>{descriptions[engine]}</p>
              </div>
              <span>{active && <Check size={13} strokeWidth={3} />}</span>
            </label>
          )
        })}
      </div>
      <div className="row imageChatPref">
        <MessagesSquare size={20} />
        <div className="grow">
          <b>{t('快捷对话')}</b>
          <p>{t('适用于快捷窗和划词浮窗中的图片对话。')}</p>
        </div>
        <select
          aria-label={t('快捷对话')}
          value={prefs.quickChat}
          onChange={(e) => edit({ ...prefs, quickChat: e.target.value as ImageEngine })}
        >
          {engines.map((engine) => (
            <option key={engine} value={engine}>
              {labels[engine]}
            </option>
          ))}
        </select>
      </div>
      <div className="imageNotice">
        <ShieldCheck size={17} />
        <span>{t('首次上传图片时会请求确认。可在图片预览中临时切换引擎。')}</span>
      </div>
    </section>
  )
}
