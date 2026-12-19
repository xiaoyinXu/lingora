import lessons from './daily.json' with { type: 'json' }
const { words, phrases } = lessons
// Rotate by local calendar day, independent of daylight saving time.
export function daily(date: Date) {
  const day = Math.floor(
    (Date.UTC(date.getFullYear(), date.getMonth(), date.getDate()) - Date.UTC(2026, 11, 20)) / 86400000,
  )
  const [word, ipa, pos, meaning, example] = words[((day % words.length) + words.length) % words.length]
  const [sentence, translation] = phrases[((day % phrases.length) + phrases.length) % phrases.length]
  return { word, ipa, pos, meaning, example, sentence, translation }
}
