import { contextBridge, ipcRenderer } from 'electron'
import type { Bridge } from './store.js'
const api: Bridge = {
  imageSettings: () => ipcRenderer.invoke('image-settings'),
  scanImage: (bytes) => ipcRenderer.invoke('scan-image', bytes),
  run: (action) => ipcRenderer.invoke('request', action),
  pronunciation: () => ipcRenderer.invoke('pronunciation'),
  dailySettings: () => ipcRenderer.invoke('daily-settings'),
  aiSettings: () => ipcRenderer.invoke('ai-settings'),
  language: () => ipcRenderer.invoke('language'),
  changeDaily: (part) => ipcRenderer.send('change-daily', part),
  retryDaily: () => ipcRenderer.send('retry-daily'),
  resizeQuick: (height) => ipcRenderer.send('quick-height', height),
  onLanguage: (fn) => {
    const handle = (_: unknown, next: Parameters<typeof fn>[0]) => fn(next)
    ipcRenderer.on('language', handle)
    return () => {
      ipcRenderer.off('language', handle)
    }
  },
  saveSettings: (key, voice, selection, ai, language, daily, images) =>
    ipcRenderer.invoke('save-settings', key, voice, selection, ai, language, daily, images),
  selectionInfo: (open) => ipcRenderer.invoke('selection-info', open),
  copySelectionText: (text) => ipcRenderer.invoke('selection-copy', text),
  panel: (action, id, height, width) => ipcRenderer.send('selection-panel', action, id, height, width),
  onManualResize: (fn) => {
    const handler = (_event: unknown, id: number) => fn(id)
    ipcRenderer.on('selection-manual', handler)
    return () => ipcRenderer.off('selection-manual', handler)
  },
  resizePanel: (id, edge, size, finish) => ipcRenderer.send('selection-resize', id, edge, size, finish),
  movePanel: (id, x, y) => ipcRenderer.send('selection-move', id, x, y),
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
