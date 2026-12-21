// Never infer opt-in from activeTab or a host grant alone.
const allSites = { id: 'lingora-all-sites', matches: ['https://*/*', 'http://*/*'] }
function siteFor(href) {
  if (!/^https?:\/\//.test(href)) return
  const url = new URL(href)
  const pattern = url.protocol + '//' + url.hostname + '/*'
  return { id: 'lingora-' + encodeURIComponent(pattern), matches: [pattern], host: url.hostname }
}
async function selectionAccess(site) {
  const ids = site ? [allSites.id, site.id] : [allSites.id]
  const rules = await chrome.scripting.getRegisteredContentScripts({ ids })
  const globalRule = rules.find((r) => r.id === allSites.id)
  const excluded = globalRule?.excludeMatches ?? []
  const all = !!globalRule && (await chrome.permissions.contains({ origins: allSites.matches }))
  const enabled =
    !!site &&
    (all
      ? !excluded.includes('*://' + site.host + '/*')
      : !globalRule && rules.some((r) => r.id === site.id)) &&
    (await chrome.permissions.contains({ origins: site.matches }))
  return { all, enabled, excluded }
}

// Registration handles new documents. Update the open ones without forcing a reload.
async function applyToOpenTabs(matches, enable, excluded = []) {
  const tabs = await chrome.tabs.query({ url: matches })
  await Promise.allSettled(
    tabs
      .filter((tab) => {
        const site = siteFor(tab.url)
        return !tab.discarded && site && !excluded.includes('*://' + site.host + '/*')
      })
      .map(({ id }) =>
        enable
          ? chrome.scripting.executeScript({ target: { tabId: id }, files: ['selection.js'] })
          : chrome.tabs.sendMessage(id, { stopSelection: true }),
      ),
  )
}
