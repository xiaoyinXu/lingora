import type { Entry } from './store.js'

export const modes = ['smart', 'toolbar', 'service', 'shortcut'] as const
export type SelectionSettings = {
  enabled: boolean
  mode: (typeof modes)[number]
  delay: number
  readAloud: boolean
  excluded: string
}
export const selectionDefaults: SelectionSettings = {
  enabled: true,
  mode: 'smart',
  delay: 300,
  readAloud: false,
  excluded: '微信, WeChat, 1Password, Bitwarden, KeePassXC, Dashlane, 密码, Passwords',
}
export function validateSelection(s: SelectionSettings) {
  if (
    !s ||
    typeof s.enabled !== 'boolean' ||
    typeof s.readAloud !== 'boolean' ||
    !modes.includes(s.mode) ||
    !Number.isInteger(s.delay) ||
    s.delay < 0 ||
    s.delay > 1500 ||
    typeof s.excluded !== 'string' ||
    s.excluded.length > 2048
  )
    throw Error('请检查划词助手设置。')
  return {
    enabled: s.enabled,
    mode: s.mode,
    readAloud: s.readAloud,
    delay: s.delay,
    excluded: s.excluded.trim(),
  }
}

export type Target = { name: string; bundle: string }
export type Point = { x: number; y: number }
export type SelectionInfo = { prefs: SelectionSettings; trusted: boolean; available: boolean }
export type SelectionPayload = {
  id: number
  text: string
  kind: 'word' | 'en' | 'zh'
  auto: boolean
  readAloud: boolean
  entry?: Entry
  saved: boolean
}
export function excluded(target: Target, settings: SelectionSettings) {
  const name = target.name.toLowerCase()
  const bundle = target.bundle.toLowerCase()
  if (!name && !bundle) return true
  if (
    /^(com\.apple\.(passwords|keychainaccess|securityagent)|com\.agilebits\.|com\.1password\.|com\.bitwarden\.)/.test(
      bundle,
    )
  )
    return true
  return settings.excluded.split(/[,，;；\n]/).some((s) => {
    const value = s
      .trim()
      .toLowerCase()
      .replace(/\.app$/, '')
    return value && (name === value || bundle === value || bundle.startsWith(value + '.'))
  })
}
export function classify(raw: string) {
  const text = raw.trim()
  if (!text || text.length > 5000 || /[\u0000-\u0008\u000b\u000c\u000e-\u001f]/.test(text)) return
  if (/\p{Script=Han}/u.test(text)) return { kind: 'zh' as const, text }
  if (!/[A-Za-z]/.test(text)) return
  const word = text.replace(/^[“‘"'(\[]+|[”’"'),.:;!?\]]+$/g, '')
  if (/^[a-zA-Z]+(?:[’'-][A-Za-z]+)*$/.test(word) && word.length <= 80)
    return { kind: 'word' as const, text: word.replaceAll('’', "'") }
  return { kind: 'en' as const, text }
}
export function panelBounds(
  point: Point,
  area: Point & { width: number; height: number },
  height: number,
) {
  const width = Math.min(392, area.width - 16)
  height = Math.min(Math.max(40, Math.ceil(height)), area.height - 16, 460)
  const x = Math.round(
    Math.min(area.x + area.width - width - 8, Math.max(area.x + 8, point.x - width / 2)),
  )
  const y = point.y + height + 24 <= area.y + area.height ? point.y + 16 : point.y - height - 24
  return {
    x,
    y: Math.round(Math.max(area.y + 8, Math.min(y, area.y + area.height - height - 8))),
    width,
    height,
  }
}
