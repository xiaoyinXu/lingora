import type { ModelReasoningEffort } from '@openai/codex-sdk'

export const scenes = ['explain', 'translate', 'chat', 'grammar'] as const
export type Scene = (typeof scenes)[number]
export type Effort = ModelReasoningEffort
export type Model = { id: string; name: string; efforts: Effort[]; fast: boolean }
export type Profile = { model: string; effort: Effort; fast: boolean }
export type AISettings = {
  base: Profile
  overrides: Partial<Record<Scene, Partial<Profile>>>
  cache: boolean
}
export type AIInfo = { models: Model[]; prefs: AISettings; fallback: boolean }
export const effortNames: Record<Effort, string> = {
  minimal: 'Minimal',
  low: 'Low',
  medium: 'Medium',
  high: 'High',
  xhigh: 'XHigh',
  max: 'Max',
  ultra: 'Ultra',
  persistent: 'Persistent',
}
export const defaultModel: Model = {
  id: 'gpt-6.3-astra',
  name: 'GPT-6.3 Astra',
  efforts: ['low', 'medium', 'high'],
  fast: true,
}

export function defaultsAI(models: Model[] = [defaultModel]): AISettings {
  const model = models.find((m) => m.id === defaultModel.id) ?? models[0]
  const effort = model.efforts.includes('low') ? 'low' : model.efforts[0]
  const overrides: AISettings['overrides'] = {}
  for (const [scene, desired] of [
    ['chat', 'medium'],
    ['grammar', 'high'],
  ] as const)
    overrides[scene] = { effort: model.efforts.includes(desired) ? desired : effort, fast: false }
  return { base: { model: model.id, effort, fast: model.fast }, overrides, cache: true }
}
export function profileFor(prefs: AISettings, scene: Scene): Profile {
  return { ...prefs.base, ...prefs.overrides[scene] }
}
export function validateAI(value: AISettings, models?: Model[]): AISettings {
  const invalid = () => {
    throw Error('AI 设置无效，请检查模型、推理强度和 Fast Mode。')
  }
  if (
    !value?.base ||
    typeof value.cache !== 'boolean' ||
    !value.overrides ||
    typeof value.overrides !== 'object' ||
    Array.isArray(value.overrides)
  )
    return invalid()
  function check(p: Profile) {
    if (
      typeof p.model !== 'string' ||
      !/^[a-zA-Z0-9][a-zA-Z0-9._-]{0,99}$/.test(p.model) ||
      typeof p.effort !== 'string' ||
      !Object.hasOwn(effortNames, p.effort) ||
      typeof p.fast !== 'boolean'
    )
      invalid()
    if (models) {
      const m = models.find((m) => m.id === p.model)
      if (!m || !m.efforts.includes(p.effort) || (p.fast && !m.fast)) invalid()
    }
  }
  check(value.base)
  const { model, effort, fast } = value.base
  const result: AISettings = { base: { model, effort, fast }, overrides: {}, cache: value.cache }
  for (const scene of scenes) {
    const row = value.overrides[scene]
    if (row === undefined) continue
    if (!row || typeof row !== 'object' || Array.isArray(row)) return invalid()
    const clean: Partial<Profile> = {}
    if ('model' in row) clean.model = row.model
    if ('effort' in row) clean.effort = row.effort
    if ('fast' in row) clean.fast = row.fast
    result.overrides[scene] = clean
    check(profileFor(result, scene))
  }
  return result
}

export function changeProfile(
  prefs: AISettings,
  models: Model[],
  row: Scene | 'base',
  patch: Partial<Profile>,
): AISettings {
  const updated: AISettings = { ...prefs, overrides: { ...prefs.overrides } }
  if (row === 'base') updated.base = { ...prefs.base, ...patch }
  else updated.overrides[row] = { ...prefs.overrides[row], ...patch }
  // Changing a model must never retain an incompatible effort or speed.
  for (const key of ['base', ...scenes] as const) {
    const value = key === 'base' ? updated.base : profileFor(updated, key)
    const m = models.find((m) => m.id === value.model)
    if (!m) continue
    const next = { ...value }
    if (!m.efforts.includes(value.effort)) next.effort = m.efforts[0]
    if (!m.fast) next.fast = false
    if (key === 'base') updated.base = next
    else {
      // Existing overrides stay pinned if the default temporarily matches them.
      const diff = Object.fromEntries(
        (Object.keys(next) as (keyof Profile)[])
          .filter(
            (k) =>
              next[k] !== updated.base[k] ||
              (prefs.overrides[key]?.[k] !== undefined && !(row === key && k in patch)),
          )
          .map((k) => [k, next[k]]),
      )
      if (Object.keys(diff).length) updated.overrides[key] = diff
      else delete updated.overrides[key]
    }
  }
  return updated
}
