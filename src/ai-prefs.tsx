import { useLanguage } from './language'
import React from 'react'
import {
  BookOpen,
  Languages,
  MessagesSquare,
  TextSearch,
  Zap,
  RotateCcw,
  SlidersHorizontal,
  Database,
} from 'lucide-react'
import {
  changeProfile,
  effortNames,
  profileFor,
  scenes,
  type AIInfo,
  type AISettings,
  type Profile,
  type Scene,
} from '../desktop/ai-settings'

type Row = Scene | 'base'
export function AIPrefs({ info, edit }: { info: AIInfo; edit: (prefs: AISettings) => void }) {
  const { t, language } = useLanguage()

  const rows = {
    base: [t('默认配置'), SlidersHorizontal],
    explain: [t('查词讲解'), BookOpen],
    translate: [t('中英翻译'), Languages],
    chat: [t('AI 对话'), MessagesSquare],
    grammar: [t('语法分析'), TextSearch],
  } as const
  const { models, prefs } = info
  const profile = (row: Row) => (row === 'base' ? prefs.base : profileFor(prefs, row))
  function change(row: Row, patch: Partial<Profile>) {
    edit(changeProfile(prefs, models, row, patch))
  }
  function controls(row: Row) {
    const [label, Symbol] = rows[row]
    const value = profile(row)
    const model = models.find((m) => m.id === value.model)
    const different = row !== 'base' && !!prefs.overrides[row]
    return (
      <div key={row} className={'aiGrid ' + (row === 'base' ? 'baseRow' : 'sceneRow')}>
        <span className="sceneLabel">
          <Symbol size={16} />
          {label}
        </span>
        <select
          aria-label={label + (language === 'en' ? ' ' : '') + t('模型')}
          value={value.model}
          onChange={(e) => change(row, { model: e.target.value })}
        >
          {!model && (
            <option disabled value={value.model}>
              {value.model} {t('· 不可用')}
            </option>
          )}
          {models.map((m) => (
            <option key={m.id} value={m.id}>
              {m.name}
            </option>
          ))}
        </select>
        <select
          aria-label={label + (language === 'en' ? ' ' : '') + t('推理强度')}
          disabled={!model}
          value={value.effort}
          onChange={(e) => change(row, { effort: e.target.value as Profile['effort'] })}
        >
          {!model?.efforts.includes(value.effort) && (
            <option disabled value={value.effort}>
              {t('不可用')}
            </option>
          )}
          {model?.efforts.map((e) => (
            <option key={e} value={e}>
              {effortNames[e]}
            </option>
          ))}
        </select>
        <input
          type="checkbox"
          role="switch"
          aria-label={label + ' Fast Mode'}
          checked={value.fast}
          disabled={!model?.fast}
          title={model?.fast ? t('启用后会增加用量') : t('该模型不支持 Fast Mode')}
          onChange={(e) => change(row, { fast: e.target.checked })}
        />
        {different && (
          <button
            aria-label={label + (language === 'en' ? ' ' : '') + t('跟随默认')}
            title={t('跟随默认配置')}
            onClick={() => change(row, prefs.base)}
          >
            <RotateCcw size={14} />
          </button>
        )}
      </div>
    )
  }
  return (
    <section className="aiPrefs">
      <div className="aiGrid columnNames">
        <span>{t('使用场景')}</span>
        <span>{t('模型')}</span>
        <span>{t('推理强度')}</span>
        <span>
          <Zap size={14} />
          Fast Mode
        </span>
      </div>
      {controls('base')}
      {scenes.map(controls)}
      <p className="aiHint">
        {t('未单独修改的选项跟随默认配置。Fast Mode 可加快回复，但会消耗更多额度。')}
      </p>
      {info.fallback && (
        <p className="muted">
          {t('未找到本机模型目录，暂时显示内置模型。使用 Codex 后重新打开设置即可更新。')}
        </p>
      )}
      <div className="row aiCache">
        <Database size={17} />
        <div>
          <b>{t('本地缓存')}</b>
          <p className="muted">{t('复用相同模型与推理强度的讲解、翻译、总结和语法分析。对话不缓存。')}</p>
        </div>
        <div className="grow" />
        <input
          aria-label={t('本地缓存')}
          type="checkbox"
          role="switch"
          checked={prefs.cache}
          onChange={(e) => edit({ ...prefs, cache: e.target.checked })}
        />
      </div>
    </section>
  )
}
