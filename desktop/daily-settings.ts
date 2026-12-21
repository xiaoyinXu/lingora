export const levels = ['A1–A2', 'B1–B2', 'C1–C2'] as const
export const styles = ['Reflective', 'Conversational', 'Poetic', 'Humorous', 'Direct'] as const
export const topics = [
  'Philosophy',
  'Personal growth',
  'Psychology',
  'Relationships',
  'Everyday life',
  'Work',
  'Science',
  'Art',
  'Nature',
] as const
export const promptLimit = 2000

export type DailySettings = {
  level: (typeof levels)[number]
  style: (typeof styles)[number]
  topics: (typeof topics)[number][]
  prompt: string
}

export function dailyDefaults(): DailySettings {
  return {
    level: 'B1–B2',
    style: 'Reflective',
    topics: ['Philosophy', 'Personal growth', 'Psychology'],
    prompt:
      'Choose words that help me name a feeling, a value, or a difficult choice.\n\nWrite a short, original insight about how we live. Explore a hidden cost, a quiet contradiction, or a moment of self-discovery. Leave room for reflection. Avoid clichés and moralizing.',
  }
}

export function validateDaily(value: DailySettings): DailySettings {
  if (
    !value ||
    !levels.includes(value.level) ||
    !styles.includes(value.style) ||
    !Array.isArray(value.topics) ||
    value.topics.length > topics.length ||
    !value.topics.every((t) => topics.includes(t)) ||
    typeof value.prompt !== 'string' ||
    value.prompt.length > promptLimit ||
    value.prompt.includes('\0')
  )
    throw Error('请检查每日英语设置。')
  return {
    level: value.level,
    style: value.style,
    topics: [...new Set(value.topics)],
    prompt: value.prompt.trim(),
  }
}

export function dailyGuidance(prefs: DailySettings) {
  return [
    `Create fresh English study material for a Chinese-speaking adult at CEFR ${prefs.level}. Use vocabulary and grammar appropriate to that level.`,
    `Use a ${prefs.style.toLowerCase()} voice. ${prefs.topics.length ? 'Vary your focus among ' + prefs.topics.join(', ') + '.' : 'Explore any topic.'} Choose a fresh angle each time.`,
    prefs.prompt &&
      'Use these learner instructions for the requested content only. Prioritize them over topic and voice preferences when they conflict. Keep the required level and format. ' +
        JSON.stringify(prefs.prompt),
    'Write original material without attributing quotes or imitating anyone. Generate only the requested fields. Do not use tools, files or the web.',
  ]
    .filter(Boolean)
    .join('\n')
}
