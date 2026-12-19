import { readFileSync } from 'node:fs'
import { homedir } from 'node:os'
import { join } from 'node:path'
import { defaultModel, effortNames, type Effort, type Model } from './ai-settings.js'

type CatalogEntry = {
  slug: string
  display_name: string
  visibility: string
  supported_reasoning_levels?: { effort: Effort }[]
  additional_speed_tiers?: string[]
  service_tiers?: { id: string }[]
}
export function parseModels(entries: CatalogEntry[]): Model[] {
  const models: Model[] = []
  for (const entry of entries) {
    if (
      entry.visibility !== 'list' ||
      !entry.slug ||
      !/^[a-zA-Z0-9][a-zA-Z0-9._-]{0,99}$/.test(entry.slug)
    )
      continue
    const efforts = entry.supported_reasoning_levels
      ?.map((v) => v.effort)
      .filter((e) => Object.hasOwn(effortNames, e))
    if (!efforts?.length) continue
    models.push({
      id: entry.slug,
      name: (entry.display_name || entry.slug).replace(/^GPT-([\d.]+)-/, 'GPT-$1 '),
      efforts,
      fast: !!(
        entry.additional_speed_tiers?.includes('fast') ||
        entry.service_tiers?.some((t) => t.id === 'priority')
      ),
    })
  }
  return models
}

// The CLI refreshes this catalog when it runs. Read only model metadata,
// never launch a network request just to open Settings.
export function catalog() {
  try {
    const path = join(process.env.CODEX_HOME || join(homedir(), '.codex'), 'models_cache.json')
    const models = parseModels(JSON.parse(readFileSync(path, 'utf8')).models)
    if (models.length) return { models, fallback: false }
  } catch {
    /* First launch or incomplete cache */
  }
  return { models: [defaultModel], fallback: true }
}
