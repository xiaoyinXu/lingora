export const engines = ['smart', 'apple', 'gpt'] as const
export type ImageEngine = (typeof engines)[number]
export type ImageSettings = { translation: ImageEngine; quickChat: ImageEngine }
export const imageDefaults: ImageSettings = { translation: 'smart', quickChat: 'gpt' }

export function validateImageSettings(value: ImageSettings): ImageSettings {
  if (!engines.includes(value?.translation) || !engines.includes(value?.quickChat))
    throw Error('图片翻译设置无效。')
  return { translation: value.translation, quickChat: value.quickChat }
}

export type TextRegion = { x: number; y: number; w: number; h: number; confidence: number }

// Vision coordinates are normalized. Side-by-side text blocks, sparse captions
// and uncertain recognition benefit from retaining the original layout.
export function smartEngine(regions: TextRegion[]): 'apple' | 'gpt' {
  if (!regions.length) return 'gpt'
  // The bilingual Vision request often scores clean English lines at 0.5.
  const uncertain = regions.filter((r) => r.confidence < 0.45).length
  if (uncertain / regions.length >= 0.25) return 'gpt'
  const coverage = regions.reduce((sum, r) => sum + r.w * r.h, 0)
  if (coverage < 0.035) return 'gpt'
  for (const [index, a] of regions.entries()) {
    for (const b of regions.slice(index + 1, index + 12)) {
      const overlap = Math.min(a.y + a.h, b.y + b.h) - Math.max(a.y, b.y)
      if (overlap > Math.min(a.h, b.h) * 0.5 && (a.x + a.w + 0.04 < b.x || b.x + b.w + 0.04 < a.x))
        return 'gpt'
    }
  }
  return 'apple'
}
