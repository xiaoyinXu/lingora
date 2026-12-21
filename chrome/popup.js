const t = chrome.i18n.getMessage
for (const el of document.querySelectorAll('[data-label]')) el.textContent = t(el.dataset.label)
const allButton = document.querySelector('#all')
const siteButton = document.querySelector('#current')
const error = document.querySelector('[role=alert]')

// Local settings contain only matching patterns and exceptions, never the selection.
async function rememberRules() {
  const rules = await chrome.scripting.getRegisteredContentScripts()
  await chrome.storage.local.set({
    selectionRules: rules.map(({ id, matches, excludeMatches = [] }) => ({
      id,
      matches,
      excludeMatches,
    })),
  })
}

async function enableRule({ id, matches }) {
  if (!(await chrome.permissions.request({ origins: matches }))) {
    error.textContent = t('denied')
    return
  }
  const script = { id, matches, js: ['selection.js'], persistAcrossSessions: true }
  const rules = await chrome.scripting.getRegisteredContentScripts()
  if (rules.some((r) => r.id === id)) {
    await chrome.scripting.updateContentScripts([{ ...script, excludeMatches: [] }])
  } else {
    await chrome.scripting.registerContentScripts([script])
  }
  // A global rule supersedes the per-site rules, including pre-upgrade ones.
  const old = rules.filter((r) => (id === allSites.id ? r.id !== id : r.id === allSites.id))
  if (old.length) await chrome.scripting.unregisterContentScripts({ ids: old.map((r) => r.id) })
  await rememberRules()
  await applyToOpenTabs(matches, true)
}
async function disableRule({ id, matches }) {
  await chrome.scripting.unregisterContentScripts({ ids: [id] })
  await rememberRules()
  await applyToOpenTabs(matches, false)
  await chrome.permissions.remove({ origins: matches })
}
async function setup() {
  const [tab] = await chrome.tabs.query({ active: true, currentWindow: true })
  const site = siteFor(tab?.url)
  if (site) {
    const label = document.querySelector('#site')
    label.textContent = label.title = site.host
    siteButton.hidden = false
  }
  let state
  async function refresh() {
    state = await selectionAccess(site)
    allButton.textContent = t(state.all ? 'disableAll' : 'enableAll')
    allButton.setAttribute('aria-pressed', String(state.all))
    document.querySelector('#toggle').textContent = t(state.enabled ? 'disable' : 'enable')
    siteButton.setAttribute('aria-pressed', String(state.enabled))
    allButton.disabled = siteButton.disabled = false
  }
  async function change(global) {
    error.textContent = ''
    allButton.disabled = siteButton.disabled = true
    try {
      if (global) {
        if (state.all) await disableRule(allSites)
        else await enableRule(allSites)
      } else if (state.all) {
        const pattern = '*://' + site.host + '/*'
        const excludeMatches = state.enabled
          ? [...state.excluded, pattern]
          : state.excluded.filter((p) => p !== pattern)
        await chrome.scripting.updateContentScripts([
          { id: allSites.id, persistAcrossSessions: true, excludeMatches },
        ])
        await rememberRules()
        await applyToOpenTabs([pattern], !state.enabled)
      } else if (state.enabled) await disableRule(site)
      else await enableRule(site)
    } catch {
      error.textContent = t('failed')
    } finally {
      await refresh()
    }
  }
  allButton.onclick = () => change(true)
  siteButton.onclick = () => change(false)
  await refresh()
}
setup().catch(() => {
  error.textContent = t('failed')
})
