// "phrase" is ambiguous. Try the offline dictionary before translating it.
export function quickTarget(raw: string, forceTranslate = false) {
  const text = raw.trim()
  if (!text) return 'empty'
  if (/\p{Script=Han}/u.test(text)) return 'en'
  if (forceTranslate || text.length > 160 || /[?!。！？\n]|\.$/.test(text)) return 'zh'
  if (!/\s/.test(text)) return 'word'
  return 'phrase'
}
