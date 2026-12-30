import { useLanguage } from './language'
import React, { useState } from 'react'
import {
  ArrowRight,
  ArrowUpRight,
  BookOpen,
  CalendarDays,
  ChevronRight,
  CircleCheck,
  RotateCcw,
  RefreshCw,
  SunMedium,
  Quote,
  Search,
  X,
} from 'lucide-react'
import { useUI, Icon, request, Save, Speak, Empty, Filter, formatTime, Busy } from './shared'
import type { EventRow, Saved } from '../desktop/store'

export function queue(items: Saved[], now: number) {
  return items.filter((i) => i.due <= now).sort((a, b) => a.due - b.due)
}
function SearchBar() {
  const { t } = useLanguage()

  const { navigate } = useUI()
  const [text, set] = useState('')
  function submit() {
    const q = text.trim()
    if (q)
      navigate(
        q.length > 160 || /[\u3400-\u9fff。！？?!.]/.test(q) || q.split(/\s+/).length > 3
          ? 'translate'
          : 'dict',
        q,
      )
  }
  return (
    <div className="searchbox homeSearch">
      <Search />
      <input
        maxLength={5000}
        placeholder={t('查单词、短语，或输入句子翻译')}
        value={text}
        onChange={(e) => set(e.target.value)}
        onKeyDown={(e) => {
          if (e.key === 'Enter' && !e.nativeEvent.isComposing) submit()
        }}
      />
      {text ? (
        <button aria-label={t('搜索')} className="primary" onClick={submit}>
          <ArrowRight size={17} />
        </button>
      ) : (
        <button className="key" title={t('快捷查词')} onClick={() => window.lingora.window('quick')}>
          ⌘ K
        </button>
      )}
    </div>
  )
}
export function Today() {
  const { t, language, message } = useLanguage()

  const { data, now, navigate } = useUI()
  const { edition, error, day, draws, browsing } = data.daily
  const d = edition?.lessons[0]
  const pending = edition?.day !== day
  const refresh = (part: 'word' | 'sentence') => {
    if (pending) return null
    const label = t(part === 'word' ? '换一个单词' : '换一句话')
    if (draws?.[part] === 'loading')
      return (
        <span className="icon" role="status" aria-label={label}>
          <Busy />
        </span>
      )
    const failed = draws?.[part] === 'error'
    return (
      <Icon
        label={failed ? label + ' · ' + t('生成失败，点击重试') : label}
        onClick={() => window.lingora.changeDaily(part)}
      >
        {failed ? <RotateCcw color="#bf531f" /> : <RefreshCw />}
      </Icon>
    )
  }
  const status = pending && (
    <div className="row dailyStatus" role="status">
      {!error && <Busy />}
      <span>
        {error ? message(error) : t('Codex 正在生成今日词句…')}
        {edition && ' · ' + t('上次内容') + ' ' + edition.day}
      </span>
      {error && (
        <button className="soft" onClick={() => window.lingora.retryDaily()}>
          <RotateCcw size={14} />
          {t('重试')}
        </button>
      )}
    </div>
  )
  const due = queue(data.saved, now).length
  const rows = data.events.filter((x) => x.type === 'lookup')
  const recent = rows.filter((e, i) => rows.findIndex((j) => j.source === e.source) === i).slice(0, 5)
  const progress = data.done / Math.max(1, data.done + due)
  return (
    <>
      <div className="row title">
        <h1>{t('今日学习')}</h1>
        <div className="grow" />
        {browsing && !pending && (
          <button
            className="soft"
            disabled={Object.values(draws ?? {}).includes('loading')}
            onClick={() => window.lingora.changeDaily('today')}
          >
            <RotateCcw size={14} />
            {t('回到今日词句')}
          </button>
        )}
        <div className="date">
          <CalendarDays size={16} />
          {new Date(now).toLocaleDateString(language, {
            month: 'long',
            day: 'numeric',
            weekday: 'long',
          })}
        </div>
      </div>
      <SearchBar />
      {d && status}
      <section className="hero">
        <div className="overline">
          <SunMedium size={19} /> {t('每日一词')} {language === 'zh-CN' && <em>WORD OF THE DAY</em>}
        </div>
        {d ? (
          <>
            <div className="row word">
              <button onClick={() => navigate('dict', d.word)}>{d.word}</button>
              <Speak text={d.word} />
              <Save front={d.word} back={d.pos + ' ' + d.meaning} kind="word" />
              {refresh('word')}
            </div>
            <div className="ipa">/{d.ipa}/</div>
            <div className="meaning">
              <i>{d.pos}</i> {d.meaning}
            </div>
            <div className="example">{d.example}</div>
          </>
        ) : (
          status
        )}
      </section>
      <div className="duo">
        <section className="panel sentence">
          <div className="row">
            <div className="overline">
              <Quote fill="currentColor" size={16} />
              {t('每日一句')}
            </div>
            <div className="grow" />
            {d && <Speak text={d.sentence} />}
            {d && <Save front={d.sentence} back={d.translation} kind="sentence" />}
            {d && refresh('sentence')}
          </div>
          {d ? (
            <>
              <div className="phrase">{d.sentence}</div>
              <div className="translation">{d.translation}</div>
            </>
          ) : (
            <p className="muted">{t('生成后，英文句子和中文译文会显示在这里。')}</p>
          )}
        </section>
        <section className="panel plan">
          <div className="row">
            <div className="overline">
              <RotateCcw size={16} />
              {t('间隔复习')}
            </div>
            <div className="grow" />
            <span className="muted">
              {t('今日已复习')} {data.done}
              {language === 'zh-CN' ? ' 次' : ''}
            </span>
          </div>
          <div className="row action">
            <div
              className="ring"
              style={{
                background: 'conic-gradient(var(--green) ' + progress * 360 + 'deg, #e7f1ed 0)',
              }}
            >
              <div>
                <b>{due}</b>
                {t('待复习')}
              </div>
            </div>
            <button
              className="primary"
              onClick={() => navigate(due ? 'review' : data.saved.length ? 'book' : 'dict')}
            >
              {due ? t('开始复习') : data.saved.length ? t('查看单词本') : t('去查词')}
              <ArrowRight size={16} />
            </button>
          </div>
        </section>
      </div>
      <div className="row sectionTitle">
        <h3>{recent.length ? t('最近查词') : t('推荐查词')}</h3>
        <div className="grow" />
        <button className="plain" onClick={() => navigate(recent.length ? 'history' : 'dict')}>
          {recent.length ? t('全部历史') : t('打开词典')}
          <ChevronRight size={15} />
        </button>
      </div>
      {recent.length ? (
        recent.map((e) => (
          <div className="line" key={e.id}>
            <button className="lookupLink" onClick={() => navigate('dict', e.source)}>
              <b>{e.source}</b>
              <span>{e.result.split('\n')[0]}</span>
            </button>
            <Speak text={e.source} />
            <Save front={e.source} back={e.result} kind="word" />
          </div>
        ))
      ) : (
        <div className="chips">
          {['serendipity', 'resilient', 'subtle', 'clarify', 'thrive', 'perspective'].map((word) => (
            <button key={word} onClick={() => navigate('dict', word)}>
              {word}
              <ArrowUpRight size={14} />
            </button>
          ))}
        </div>
      )}
    </>
  )
}

export function Records({ book = false }: { book?: boolean }) {
  const { t, language, message: localize } = useLanguage()

  const names = {
    lookup: t('查词'),
    explain: t('AI 讲解'),
    grammar: t('语法分析'),
    summary: t('摘要'),
    discuss: t('划词对话'),
    quickChat: t('快捷对话'),
    en: t('中译英'),
    zh: t('英译中'),
    review: t('复习'),
    save: t('收藏'),
    chat: t('对话'),
  }
  const { data, navigate, now } = useUI()
  const filters = book
    ? { all: t('全部'), word: t('单词'), sentence: t('句子') }
    : {
        all: t('全部'),
        lookup: t('查词'),
        translation: t('翻译'),
        summary: t('摘要'),
        chat: t('对话'),
        review: t('复习'),
        save: t('收藏'),
        explain: t('AI 讲解'),
        grammar: t('语法'),
      }
  const [filter, set] = useState('all')
  const resultText = (entry: EventRow) =>
    entry.type === 'review' ? localize(entry.result) : entry.result
  const [q, change] = useState('')
  const [detail, show] = useState<Saved | EventRow>()
  const matches = (s: string) => s.toLowerCase().includes(q.trim().toLowerCase())
  const items = book
    ? data.saved.filter(
        (x) => matches(x.front + ' ' + x.back) && (filter === 'all' || x.kind === filter),
      )
    : data.events.filter(
        (e) =>
          matches(e.source + ' ' + resultText(e)) &&
          (filter === 'all' ||
            (filter === 'translation'
              ? ['en', 'zh'].includes(e.type)
              : filter === 'chat'
                ? ['chat', 'discuss', 'quickChat'].includes(e.type)
                : filter === e.type)),
      )
  return (
    <>
      <div className="row title">
        <h1>{book ? t('单词本') : t('学习历史')}</h1>
        <div className="grow" />
        {book && (
          <button className="primary" onClick={() => navigate('review')}>
            {t('开始复习')} <ArrowRight size={16} />
          </button>
        )}
      </div>
      <div className="row filters">
        <div className="tabs">
          {Object.entries(filters).map(([f, label]) => (
            <button className={filter === f ? 'chosen' : ''} onClick={() => set(f)} key={f}>
              {label}
            </button>
          ))}
        </div>
        <div className="grow" />
        <Filter value={q} change={change} />
      </div>
      {!items.length ? (
        <Empty
          title={
            q || filter !== 'all' ? t('没有匹配的记录') : book ? t('还没有收藏') : t('还没有学习记录')
          }
          desc={
            book
              ? t('查词、翻译或读每日一句时，点击书签即可收藏。')
              : t('查词、翻译和复习后，记录会显示在这里。')
          }
        />
      ) : (
        <div className="panel list">
          {items.map((item) => {
            const saved = 'front' in item
            const front = saved ? item.front : item.source
            return (
              <div className="line" key={item.id}>
                <button onClick={() => show(item)} className="record">
                  <small>
                    {saved ? (item.kind === 'word' ? t('单词') : t('句子')) : names[item.type]}
                  </small>
                  <div className="grow">
                    <b>{front}</b>
                    <span>{saved ? item.back : resultText(item)}</span>
                  </div>
                  <time>
                    {saved
                      ? item.due <= now
                        ? t('待复习')
                        : formatTime(item.due, language) + (language === 'en' ? '' : ' 复习')
                      : formatTime(item.time, language)}
                  </time>
                </button>
                {saved ? (
                  <>
                    <Speak text={front} />
                    <Save {...item} />
                  </>
                ) : (
                  <ChevronRight size={16} />
                )}
              </div>
            )
          })}
        </div>
      )}
      {!book && <p className="muted">{t('显示最近 500 条记录')}</p>}
      {detail && (
        <div className="backdrop" onClick={() => show(undefined)}>
          <section className="panel modal" onClick={(e) => e.stopPropagation()}>
            <div className="row">
              <h3>{'front' in detail ? t('收藏详情') : names[detail.type]}</h3>
              <div className="grow" />
              <Icon label={t('关闭')} onClick={() => show(undefined)}>
                <X />
              </Icon>
            </div>
            {'front' in detail ? (
              <>
                <h2>{detail.front}</h2>
                <div className="definition">{detail.back}</div>
                <button
                  className="soft"
                  onClick={() => navigate(detail.kind === 'word' ? 'dict' : 'translate', detail.front)}
                >
                  {detail.kind === 'word' ? t('打开词典') : t('打开翻译')} <ArrowRight size={16} />
                </button>
              </>
            ) : (
              <>
                <div className="definition">{detail.source}</div>
                <p className="english">{resultText(detail)}</p>
                {['lookup', 'explain', 'en', 'zh', 'grammar'].includes(detail.type) && (
                  <button
                    className="soft"
                    onClick={() =>
                      navigate(
                        ['en', 'zh', 'grammar'].includes(detail.type) ? 'translate' : 'dict',
                        detail.source,
                      )
                    }
                  >
                    {t('再次打开')} <ArrowRight size={16} />
                  </button>
                )}
              </>
            )}
          </section>
        </div>
      )}
    </>
  )
}
export function Review() {
  const { t, language } = useLanguage()

  const { data, now, navigate, notify } = useUI()
  const [flipped, flip] = useState<number>()
  const [pending, set] = useState(false)
  const due = queue(data.saved, now)
  const item = due[0]
  const next = Math.min(...data.saved.map((i) => i.due))
  async function rate(grade: 1 | 2 | 3 | 4) {
    set(true)
    try {
      await request({ op: 'grade', grade, id: item.id })
      flip(undefined)
    } catch (e) {
      notify((e as Error).message)
    } finally {
      set(false)
    }
  }
  return (
    <>
      <div className="row title">
        <h1>{t('间隔复习')}</h1>
        <div className="grow" />
        <span className="muted">
          {t('今日已复习')} {data.done}
          {language === 'zh-CN' ? ' 次' : ''}
        </span>
      </div>
      <div className="panel review">
        {item ? (
          <>
            <div className="overline">
              <BookOpen size={16} />
              {item.kind === 'word' ? t('单词') : t('句子')} · {language === 'zh-CN' ? '剩余 ' : ''}
              {due.length}
              {language === 'en' ? ' left' : ' 张'}
            </div>
            <div className="face">{item.front}</div>
            <Speak text={item.front} />
            {flipped !== item.id ? (
              <button className="primary" onClick={() => flip(item.id)}>
                {t('显示答案')}
              </button>
            ) : (
              <>
                <div className="answer">{item.back}</div>
                <div className="ratings">
                  {[t('忘记了'), t('困难'), t('记得'), t('简单')].map((s, i) => (
                    <button
                      className="soft"
                      key={s}
                      disabled={pending}
                      onClick={() => rate((i + 1) as 1 | 2 | 3 | 4)}
                    >
                      {s}
                    </button>
                  ))}
                </div>
              </>
            )}
          </>
        ) : (
          <>
            <CircleCheck size={42} color="var(--green)" />
            <Empty
              title={data.saved.length ? t('本轮复习完成') : t('暂无待复习卡片')}
              desc={
                data.saved.length
                  ? t('下次复习时间 · ') + formatTime(next, language)
                  : t('先收藏一个单词或一句话，就可以开始复习。')
              }
            />
            <button className="soft" onClick={() => navigate('today')}>
              {t('返回今日学习')}
            </button>
          </>
        )}
      </div>
      <p className="muted center">{t('FSRS 会根据每次回忆的难度，安排下一次复习时间。')}</p>
    </>
  )
}
