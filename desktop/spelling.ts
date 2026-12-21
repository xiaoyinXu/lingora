import type { DatabaseSync } from 'node:sqlite'

export type Correction = { word: string; meaning: string; automatic: boolean }
type Match = Omit<Correction, 'automatic'> & { common: boolean; distance: number; score: number }

// The dictionary builder indexes the same seven-letter prefixes. A missing
// letter, an extra letter or a swap can leave both words with a shared key.
function keys(text: string, limit: number) {
  const variants = new Set([text.slice(0, 7)])
  for (let pass = 0; pass < limit; pass++) {
    for (const value of [...variants]) {
      for (let i = 0; i < value.length; i++) variants.add(value.slice(0, i) + value.slice(i + 1))
    }
  }
  return [...variants]
}

// Optimal string alignment distance. Adjacent transpositions count as one edit.
function distance(input: string, word: string, limit: number) {
  const n = word.length
  if (Math.abs(input.length - n) > limit) return limit + 1
  let older = new Uint8Array(n + 1)
  let last = new Uint8Array(n + 1)
  let row = new Uint8Array(n + 1)
  for (let j = 0; j <= n; j++) last[j] = j
  for (let i = 1; i <= input.length; i++) {
    let best = (row[0] = i)
    for (let j = 1; j <= n; j++) {
      const substitution = input[i - 1] === word[j - 1] ? 0 : 1
      let cost = Math.min(last[j] + 1, row[j - 1] + 1, last[j - 1] + substitution)
      if (i > 1 && j > 1 && input[i - 1] === word[j - 2] && input[i - 2] === word[j - 1])
        cost = Math.min(cost, older[j - 2] + 1)
      row[j] = cost
      best = Math.min(best, cost)
    }
    if (best > limit) return limit + 1
    ;[older, last, row] = [last, row, older]
  }
  return last[n]
}

export function corrections(dict: DatabaseSync, raw: string, exact = false): Correction[] {
  if (!/^[a-z]{3,32}$/i.test(raw)) return []
  const input = raw.toLowerCase()
  const limit = input.length >= 6 && !exact ? 2 : 1
  const rows = dict
    .prepare(
      `
    SELECT word, frequency, tag, substr(coalesce(nullif(translation,''),definition),1,70) AS meaning
    FROM dictionary WHERE rowid IN (
      SELECT id FROM spelling WHERE key IN (SELECT value FROM json_each(?))
    ) AND length(word) BETWEEN ? AND ?
  `,
    )
    .all(JSON.stringify(keys(input, limit)), input.length - limit, input.length + limit)
  const matches = new Map<string, Match>()
  for (const r of rows) {
    const word = String(r.word)
    const lower = word.toLowerCase()
    const frequency = Number(r.frequency)
    const common = frequency < 999999 || !!r.tag
    if (lower === input || (!common && (exact || input.length < 5 || /^[A-Z]/.test(word)))) continue
    const edits = distance(input, lower, limit)
    if (edits > limit || (!common && edits > 1)) continue
    const swap =
      edits === 1 &&
      input.length === lower.length &&
      [...input].filter((c, i) => lower[i] !== c).length === 2
    const repeated = input.replace(/(.)\1+/g, '$1') === lower.replace(/(.)\1+/g, '$1')
    // A rare exact entry can be a valid abbreviation. Only flag obvious
    // transpositions or doubled letters, without replacing the original.
    if (exact && !swap && (!repeated || input.length < 5)) continue
    let prefix = 0
    while (prefix < 7 && input[prefix] === lower[prefix]) prefix++
    // Prefer common headwords over obscure variants. An omitted letter
    // often leaves more of the original word intact than a substitution.
    const omission = edits === 1 && lower.length > input.length
    const score =
      edits * 10 +
      (common ? Math.log10(Math.min(frequency, 50000)) : 16.5) -
      (omission ? 1 : 0) -
      (swap || repeated ? 3 : 0) -
      prefix * 0.65 +
      (prefix === 0 ? 1.5 : 0)
    if (score >= (matches.get(lower)?.score ?? Infinity)) continue
    matches.set(lower, {
      word,
      meaning: String(r.meaning).split('\n')[0],
      common,
      distance: edits,
      score,
    })
  }
  const ranked = [...matches.values()].sort((a, b) => a.score - b.score || a.word.localeCompare(b.word))
  return ranked
    .filter((m) => m.score <= ranked[0].score + 5)
    .slice(0, 3)
    .map(({ word, meaning, common, distance, score }, i) => ({
      word,
      meaning,
      automatic:
        !exact &&
        i === 0 &&
        common &&
        input.length >= (distance === 1 ? 4 : 7) &&
        (!ranked[1] || ranked[1].score - score >= 1.5),
    }))
}
