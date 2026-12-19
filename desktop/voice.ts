export type Accent = 'en_US' | 'en_GB'
export type Voices = Record<Accent, string[]>
export type Pronunciation = { accent: Accent; voices: Record<Accent, string>; rate: number }
export type VoiceSettings = { options: Voices; current: Pronunciation }
export const accents: Accent[] = ['en_US', 'en_GB']

export function defaults(options: Voices): Pronunciation {
  return {
    accent: options.en_US.length ? 'en_US' : 'en_GB',
    voices: { en_US: options.en_US[0] ?? '', en_GB: options.en_GB[0] ?? '' },
    rate: 1,
  }
}

export function validRate(rate: unknown): rate is number {
  return typeof rate === 'number' && rate >= 0.5 && rate <= 1.5
}

export function resolvePreferences(options: Voices, saved?: Pronunciation) {
  const result = defaults(options)
  if (!saved) return result
  if (accents.includes(saved.accent) && options[saved.accent].length) result.accent = saved.accent
  for (const locale of accents) {
    if (options[locale].includes(saved.voices?.[locale])) result.voices[locale] = saved.voices[locale]
  }
  if (validRate(saved.rate)) result.rate = saved.rate
  return result
}
