/**
 * Backup Snapshot Integrity Verifier
 *
 * Validates a gzip backup produced by scripts/backup-appwrite.ts:
 * - file exists and gunzips cleanly
 * - JSON parses with the expected top-level shape
 * - collections map contains arrays of documents
 * - reports per-collection counts and total documents
 *
 * Usage:
 *   npx tsx scripts/verify-backup.ts                      # newest backup-*.json.gz in BACKUP_DIR
 *   npx tsx scripts/verify-backup.ts backups/backup-....json.gz
 *
 * Exits non-zero on any integrity failure (used as a CI gate so a corrupt
 * snapshot can never be uploaded as a restorable artifact).
 */

import fs from 'fs'
import path from 'path'
import zlib from 'zlib'

const BACKUP_DIR = process.env.BACKUP_DIR || path.join(process.cwd(), 'backups')

function resolveBackupFile(arg?: string): string {
  if (arg && fs.existsSync(arg) && fs.statSync(arg).isFile()) return arg

  const dir = arg ?? BACKUP_DIR
  if (!fs.existsSync(dir)) {
    throw new Error(`Backup directory not found: ${dir}`)
  }

  const candidates = fs
    .readdirSync(dir)
    .filter((name) => name.startsWith('backup-') && name.endsWith('.json.gz'))
    .map((name) => path.join(dir, name))
    .sort((a, b) => fs.statSync(b).mtimeMs - fs.statSync(a).mtimeMs)

  if (candidates.length === 0) {
    throw new Error(`No backup-*.json.gz files found in ${dir}`)
  }
  return candidates[0]
}

function verify(file: string): void {
  const raw = fs.readFileSync(file)

  let json: string
  try {
    json = zlib.gunzipSync(raw).toString('utf8')
  } catch (err: any) {
    throw new Error(`Gunzip failed — snapshot is corrupt: ${err?.message}`)
  }

  let snapshot: any
  try {
    snapshot = JSON.parse(json)
  } catch (err: any) {
    throw new Error(`JSON parse failed — snapshot is corrupt: ${err?.message}`)
  }

  if (!snapshot || typeof snapshot !== 'object' || Array.isArray(snapshot)) {
    throw new Error('Snapshot root must be an object')
  }
  if (typeof snapshot.createdAt !== 'string' || snapshot.createdAt.length === 0) {
    throw new Error('Snapshot missing createdAt timestamp')
  }
  if (typeof snapshot.databaseId !== 'string' || snapshot.databaseId.length === 0) {
    throw new Error('Snapshot missing databaseId')
  }
  if (
    !snapshot.collections ||
    typeof snapshot.collections !== 'object' ||
    Array.isArray(snapshot.collections)
  ) {
    throw new Error('Snapshot missing collections map')
  }

  const collectionIds = Object.keys(snapshot.collections)
  if (collectionIds.length === 0) {
    throw new Error('Snapshot contains zero collections — every collection fetch failed')
  }

  let totalDocs = 0
  const rows: string[] = []
  for (const id of collectionIds.sort()) {
    const docs = snapshot.collections[id]
    if (!Array.isArray(docs)) {
      throw new Error(`Collection '${id}' is not an array of documents`)
    }
    totalDocs += docs.length
    rows.push(`    ${id.padEnd(30)} ${docs.length}`)
  }

  const sizeKb = Math.round((raw.length / 1024) * 10) / 10
  console.log(`Backup verification PASSED: ${path.basename(file)}`)
  console.log(`  created:   ${snapshot.createdAt}`)
  console.log(`  database:  ${snapshot.databaseId}`)
  console.log(`  size:      ${sizeKb} KB (gzipped)`)
  console.log(`  collections (${collectionIds.length}):`)
  console.log(rows.join('\n'))
  console.log(`  total documents: ${totalDocs}`)

  if (totalDocs === 0) {
    // Integrity is fine (shape + parse succeeded) but an empty backup is
    // suspicious — surface it loudly without failing an empty-but-valid DB.
    console.warn('  WARNING: snapshot contains zero documents')
  }
}

try {
  const file = resolveBackupFile(process.argv[2])
  verify(file)
} catch (err: any) {
  console.error(`Backup verification FAILED: ${err?.message}`)
  process.exit(1)
}
