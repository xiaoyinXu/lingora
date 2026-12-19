import { DatabaseSync } from 'node:sqlite'
import { existsSync, linkSync, mkdirSync, mkdtempSync, rmSync } from 'node:fs'
import { join } from 'node:path'

// Use a SQLite snapshot to include committed WAL data, even if the old app crashed.
// Publish only complete snapshots. A concurrent import must never replace a user's file.
export function learningFile(home: string, previousDir: string) {
  const dir = join(home, '.lingora')
  mkdirSync(dir, { recursive: true, mode: 0o700 })
  const target = join(dir, 'lingora.db')
  const source = join(previousDir, 'lingora.db')
  if (existsSync(target) || !existsSync(source)) return target

  const staging = mkdtempSync(join(dir, '.migration-'))
  const snapshot = join(staging, 'snapshot.db')
  try {
    const legacy = new DatabaseSync(source, { readOnly: true })
    try {
      legacy.prepare('VACUUM INTO ?').run(snapshot)
    } finally {
      legacy.close()
    }
    try {
      linkSync(snapshot, target)
    } catch (e) {
      if ((e as NodeJS.ErrnoException).code !== 'EEXIST') throw e
    }
  } finally {
    rmSync(staging, { recursive: true, force: true })
  }
  return target
}
