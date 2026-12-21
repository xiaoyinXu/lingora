importScripts('access.js')
const id = 'lingora-selection'
const title = chrome.i18n.getMessage('lookup')
chrome.runtime.onInstalled.addListener(() => {
  // A second visible command would make Chrome collapse both into a submenu.
  chrome.contextMenus.removeAll(() => {
    chrome.contextMenus.create({ id, title, contexts: ['selection'] })
  })
})

async function lookup(info) {
  if (info.menuItemId !== id) return
  const text = info.selectionText?.trim()
  let status = 'invalid'
  if (text && text.length <= 5000) {
    try {
      const reply = await chrome.runtime.sendNativeMessage('local.lingora.lookup', { text })
      status = reply.status
    } catch {
      status = 'offline'
    }
  }
  const error =
    status === 'ok' ? '' : chrome.i18n.getMessage(status) || chrome.i18n.getMessage('offline')
  await chrome.action.setTitle({ title: error || title })
  await chrome.action.setBadgeText({ text: error ? '!' : '' })
  return status
}
chrome.contextMenus.onClicked.addListener(lookup)

// Page scripts cannot issue a menu command. Even if their input is malformed,
// only the passive native message can be sent here.
chrome.runtime.onMessage.addListener((message, sender, reply) => {
  if (
    sender.id !== chrome.runtime.id ||
    !sender.tab ||
    sender.frameId !== 0 ||
    !/^https?:\/\//.test(sender.url) ||
    typeof message?.selection !== 'string' ||
    !message.selection.trim() ||
    message.selection.length > 5000
  )
    return
  async function send() {
    // Also check the current rule for already open documents after revocation.
    if (!(await selectionAccess(siteFor(sender.url))).enabled) return
    await chrome.runtime.sendNativeMessage('local.lingora.lookup', { selection: message.selection })
  }
  send().then(
    () => reply(true),
    () => reply(false),
  )
  return true
})

// Chrome can discard dynamic registrations when reloading unpacked extensions.
// Restore only explicit choices that still have a matching host grant.
async function restoreSelection() {
  const { selectionRules = [] } = await chrome.storage.local.get('selectionRules')
  const existing = await chrome.scripting.getRegisteredContentScripts()
  for (const { id, matches, excludeMatches } of selectionRules) {
    if (existing.some((r) => r.id === id)) continue
    if (!(await chrome.permissions.contains({ origins: matches }))) continue
    await chrome.scripting.registerContentScripts([
      { id, matches, excludeMatches, js: ['selection.js'], persistAcrossSessions: true },
    ])
    await applyToOpenTabs(matches, true, excludeMatches)
  }
}
let restoring
function restore() {
  restoring ??= restoreSelection()
    .catch(() => console.warn('Could not restore Lingora selection rules'))
    .finally(() => {
      restoring = undefined
    })
  return restoring
}
chrome.runtime.onStartup.addListener(restore)
chrome.runtime.onInstalled.addListener(restore)
