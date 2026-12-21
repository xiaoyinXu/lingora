// Only trusted mouse selections in non-editable text on a site the user chose.
if (!globalThis.lingoraSelection) {
  const controller = new AbortController()
  globalThis.lingoraSelection = controller
  function stop(message) {
    if (message?.stopSelection !== true) return
    controller.abort()
    chrome.runtime.onMessage.removeListener(stop)
    delete globalThis.lingoraSelection
  }
  chrome.runtime.onMessage.addListener(stop)
  const editable = (node) => {
    const el = node?.nodeType === Node.ELEMENT_NODE ? node : node?.parentElement
    return (
      el?.isContentEditable || el?.closest('input,textarea,select,[role="textbox"],[contenteditable]')
    )
  }
  let down
  window.addEventListener(
    'mousedown',
    (event) => {
      down =
        event.isTrusted && event.button === 0 && !editable(event.target)
          ? { x: event.clientX, y: event.clientY }
          : null
    },
    { capture: true, signal: controller.signal },
  )
  window.addEventListener(
    'mouseup',
    (event) => {
      const start = down
      down = null
      if (
        !start ||
        !event.isTrusted ||
        event.button !== 0 ||
        !document.hasFocus() ||
        editable(event.target)
      )
        return
      if (event.detail < 2 && Math.hypot(event.clientX - start.x, event.clientY - start.y) < 3) return
      const selection = window.getSelection()
      if (
        !selection ||
        selection.isCollapsed ||
        editable(selection.anchorNode) ||
        editable(selection.focusNode)
      )
        return
      const text = selection.toString().trim()
      if (!text || text.length > 5000 || !/[A-Za-z\p{Script=Han}]/u.test(text)) return
      try {
        chrome.runtime.sendMessage({ selection: text }).catch(() => {})
      } catch {
        /* Extension reloaded. */
      }
    },
    { capture: true, signal: controller.signal },
  )
}
