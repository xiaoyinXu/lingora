// Compare words with Han characters, not raw string lengths. A single product
// name or identifier can be longer than the entire Chinese sentence around it.
const englishGrammar =
  /^(?:a|an|the|i|you|he|she|it|we|they|this|that|my|your|our|is|are|was|were|be|have|has|do|does|will|would|can|could|should|to|of|for|and|or|in|on|if|how|what|why|please)$/i
const han = /\p{Script=Han}/u

export function sourceLanguage(raw: string): 'zh' | 'en' {
  if (!han.test(raw)) return 'en'
  if (!/[a-z]/i.test(raw)) return 'zh'

  // Mask URLs, email addresses and inline code only for scoring. Send the
  // original selection unchanged. Fall back to the original if all was code.
  const prose = raw.replace(
    /https?:\/\/[^\s\p{Script=Han}]+|(?<![\w.+-])[\w.+-]+@[\w.-]+\.[a-z]+|`[^`\n]+`/giu,
    ' ',
  )
  const text = /[a-z\p{Script=Han}]/iu.test(prose) ? prose : raw
  let english = 0
  let chinese = 0
  for (const [token] of text.matchAll(/\p{Script=Han}|[a-z][a-z0-9_]*(?:[’'-][a-z0-9_]+)*/giu)) {
    if (han.test(token)) chinese++
    else if (englishGrammar.test(token)) english += 3
    else if (/[0-9_]|[a-z][A-Z]|^[A-Z]{2,}$/.test(token)) english += 0.5
    else english += 2
  }
  if (english === chinese) return /^[^a-z\p{Script=Han}]*[a-z]/iu.test(text) ? 'en' : 'zh'
  return english > chinese ? 'en' : 'zh'
}

export function translationTarget(text: string) {
  return sourceLanguage(text) === 'en' ? 'zh' : 'en'
}
