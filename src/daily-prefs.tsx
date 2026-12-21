import React from 'react'
import {
  BriefcaseBusiness,
  Brain,
  Check,
  ChevronDown,
  Coffee,
  FlaskConical,
  HeartHandshake,
  Landmark,
  Leaf,
  Palette,
  Sprout,
  Info,
} from 'lucide-react'
import { levels, styles, topics, promptLimit, type DailySettings } from '../desktop/daily-settings'
import { useLanguage } from './language'

const topicIcons = [
  Landmark,
  Sprout,
  Brain,
  HeartHandshake,
  Coffee,
  BriefcaseBusiness,
  FlaskConical,
  Palette,
  Leaf,
]

export function DailyPrefs({
  prefs,
  edit,
}: {
  prefs: DailySettings
  edit: (next: DailySettings) => void
}) {
  const { t, language } = useLanguage()
  const levelNames = [t('初级'), t('中级'), t('高级')]
  const topicNames = [
    t('哲学'),
    t('个人成长'),
    t('心理学'),
    t('人际关系'),
    t('日常生活'),
    t('职场'),
    t('科学'),
    t('艺术'),
    t('自然'),
  ]
  const styleNames = [t('哲思启发'), t('自然口语'), t('诗意'), t('幽默'), t('简洁直接')]
  return (
    <section className="dailyPrefs">
      <div className="dailyOptions">
        <label>
          {t('学习难度')}
          <span>
            <select
              value={prefs.level}
              onChange={(e) => edit({ ...prefs, level: e.target.value as DailySettings['level'] })}
            >
              {levels.map((value, i) => (
                <option key={value} value={value}>
                  {value} · {levelNames[i]}
                </option>
              ))}
            </select>
            <ChevronDown size={15} />
          </span>
        </label>
        <label>
          {t('表达风格')}
          <span>
            <select
              value={prefs.style}
              onChange={(e) => edit({ ...prefs, style: e.target.value as DailySettings['style'] })}
            >
              {styles.map((value, i) => (
                <option key={value} value={value}>
                  {styleNames[i]}
                </option>
              ))}
            </select>
            <ChevronDown size={15} />
          </span>
        </label>
      </div>
      <div className="row">
        <b id="topics-title">{t('偏好主题')}</b>
        <span className="muted">{prefs.topics.length ? t('可多选') : t('不限主题')}</span>
      </div>
      <div className="dailyTopics" role="group" aria-labelledby="topics-title">
        {topics.map((topic, i) => {
          const selected = prefs.topics.includes(topic)
          const Symbol = selected ? Check : topicIcons[i]
          return (
            <button
              key={topic}
              aria-pressed={selected}
              onClick={() =>
                edit({
                  ...prefs,
                  topics: selected ? prefs.topics.filter((x) => x !== topic) : [...prefs.topics, topic],
                })
              }
            >
              <Symbol size={14} aria-hidden />
              {topicNames[i]}
            </button>
          )
        })}
      </div>
      <div className="row">
        <label htmlFor="daily-prompt">{t('自定义提示词')}</label>
        <div className="grow" />
        <span className="muted">
          {prefs.prompt.length} / {promptLimit}
        </span>
      </div>
      <textarea
        id="daily-prompt"
        maxLength={promptLimit}
        spellCheck={false}
        aria-describedby="daily-note"
        lang={language}
        placeholder={t('用中文或英文描述你希望学习的单词和句子。')}
        value={prefs.prompt}
        onChange={(e) => edit({ ...prefs, prompt: e.target.value })}
      />
      <div className="row muted" id="daily-note">
        <Info size={14} />
        {t('下次生成词句时，Lingora 会将这些偏好和提示词发送给 Codex。')}
      </div>
    </section>
  )
}
