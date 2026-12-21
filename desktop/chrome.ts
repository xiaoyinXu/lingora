import { chmodSync, lstatSync, unlinkSync } from 'node:fs'
import { createServer } from 'node:net'
import { join } from 'node:path'
import { classify } from './selection.js'

// Only the single-instance app owns this socket. Tests get a private profile.
export function listenChrome(dir: string, lookup: (text: string, passive: boolean) => boolean) {
  const path = join(dir, 'chrome.sock')
  const server = createServer({ allowHalfOpen: true }, (socket) => {
    socket.on('error', () => socket.destroy())
    socket.setTimeout(3000, () => socket.destroy())
    socket.setEncoding('utf8')
    let message = ''
    socket.on('data', (chunk) => {
      message += chunk
      if (message.length > 5001) socket.destroy()
    })
    socket.on('end', () => {
      if (socket.destroyed) return
      const trigger = message.charCodeAt(0)
      const text = message.slice(1)
      if ((trigger !== 1 && trigger !== 2) || !classify(text)) socket.end('2')
      else socket.end(lookup(text, trigger === 1) ? '1' : '0')
    })
  })
  const warn = () => console.warn('Chrome selection channel unavailable')
  server.on('error', warn)
  try {
    const old = lstatSync(path, { throwIfNoEntry: false })
    if (old?.isSocket() && old.uid === process.getuid?.()) unlinkSync(path)
    server.listen(path, () => {
      try {
        chmodSync(path, 0o600)
      } catch {
        server.close()
        warn()
      }
    })
  } catch {
    warn()
  }
  return () => server.close()
}
