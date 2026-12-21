import {
  mkdirSync,
  writeFileSync,
  readFileSync,
  accessSync,
  constants,
  unlinkSync,
  existsSync,
} from 'node:fs'
import { join, resolve } from 'node:path'
import { homedir } from 'node:os'
import { fileURLToPath } from 'node:url'
import { createHash } from 'node:crypto'

const root = fileURLToPath(new URL('../', import.meta.url))
const extension = JSON.parse(readFileSync(join(root, 'chrome/manifest.json'), 'utf8'))
export const extensionId = createHash('sha256')
  .update(Buffer.from(extension.key, 'base64'))
  .digest('hex')
  .slice(0, 32)
  .replace(/./g, (digit) => String.fromCharCode(97 + parseInt(digit, 16)))
export const binary = join(root, 'out/Lingora.app/Contents/Helpers/LingoraChrome')
export const origin = 'chrome-extension://' + extensionId + '/'
export function register(profile, path = binary, remove = false) {
  const name = 'local.lingora.lookup'
  const dir = join(profile, 'NativeMessagingHosts')
  const file = join(dir, name + '.json')
  if (existsSync(file)) {
    const old = JSON.parse(readFileSync(file, 'utf8'))
    if (old.name !== name || old.allowed_origins?.length !== 1 || old.allowed_origins[0] !== origin)
      throw new Error('An unrelated native messaging host uses the same name.')
    if (remove) unlinkSync(file)
  }
  if (remove) return
  accessSync(path, constants.X_OK)
  mkdirSync(dir, { recursive: true, mode: 0o700 })
  const host = {
    name,
    description: 'Lingora selection lookup',
    path,
    type: 'stdio',
    allowed_origins: [origin],
  }
  writeFileSync(file, JSON.stringify(host, null, 2) + '\n', { mode: 0o600 })
  return file
}
if (resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const profile = join(homedir(), 'Library/Application Support/Google/Chrome')
  console.log(
    register(profile, binary, process.argv.includes('--remove')) ?? 'Removed Lingora native host',
  )
}
