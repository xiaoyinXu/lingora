import { contextBridge, ipcRenderer } from 'electron'
import type { Bridge } from './store.js'
const api: Bridge = {
  run: (action) => ipcRenderer.invoke('request', action),
  pronunciation: () => ipcRenderer.invoke('pronunciation'),
  aiSettings: () => ipcRenderer.invoke('ai-settings'),
  saveSettings: (key, voice, selection, ai) =>
    ipcRenderer.invoke('save-settings', key, voice, selection, ai),
  selectionInfo: (open) => ipcRenderer.invoke('selection-info', open),
  panel: (action, id, height) => ipcRenderer.send('selection-panel', action, id, height),
  listenSelection: (fn) => {
    const handler = (_: unknown, value: Parameters<typeof fn>[0]) => fn(value)
    ipcRenderer.on('selection', handler)
    return () => {
      ipcRenderer.off('selection', handler)
    }
  },
  speak: (text, preview) => ipcRenderer.invoke('speak', text, preview),
  stopSpeech: () => ipcRenderer.send('stop-speech'),
  shortcut: () => ipcRenderer.invoke('shortcut'),
  listen: (fn) => {
    const handler = (_: unknown, event: string) => fn(event)
    ipcRenderer.on('ui', handler)
    return () => {
      ipcRenderer.off('ui', handler)
    }
  },
  window: (action, word) => ipcRenderer.send('window', action, word),
}
contextBridge.exposeInMainWorld('lingora', api)
