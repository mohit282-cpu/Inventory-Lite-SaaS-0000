/**
 * Automated Appwrite Database Backup Script
 *
 * Exports tenant collections into a gzipped JSON snapshot with timestamped
 * filenames and prunes snapshots older than `BACKUP_RETENTION_DAYS` (default 30).
 *
 * Usage:
 *   APPWRITE_API_KEY=... NEXT_PUBLIC_APPWRITE_PROJECT_ID=... npx tsx scripts/backup-appwrite.ts
 */

import fs from 'fs'
import path from 'path'
import zlib from 'zlib'
import { fetchWithTimeout } from '../src/lib/fetch-with-timeout'

const ENDPOINT = (process.env.NEXT_PUBLIC_APPWRITE_ENDPOINT || 'https://cloud.appwrite.io/v1').replace(/\/+$/, '')
const PROJECT_ID = process.env.NEXT_PUBLIC_APPWRITE_PROJECT_ID || ''
const DATABASE_ID = process.env.NEXT_PUBLIC_APPWRITE_DATABASE_ID || 'inventory_lite_db'
const API_KEY = process.env.APPWRITE_API_KEY || ''
const BACKUP_DIR = process.env.BACKUP_DIR || path.join(process.cwd(), 'backups')
const RETENTION_DAYS = Number.parseInt(process.env.BACKUP_RETENTION_DAYS || '30', 10)

const COLLECTIONS = [
  'businesses',
  'business_members',
  'categories',
  'products',
  'customers',
  'suppliers',
  'sales',
  'sale_items',
  'invoices',
  'payments',
  'purchases',
  'purchase_items',
  'supplier_payments',
  'expenses',
  'stock_movements',
  'sales_returns',
  'sales_return_items',
  'audit_logs',
  'accounts',
  'journal_entries',
  'journal_lines',
  'fiscal_years',
]

async function fetchCollection(collectionId: string): Promise<unknown[]> {
  const docs: unknown[] = []
  let offset = 0
  const limit = 100

  while (true) {
    const query = new URLSearchParams()
    query.append('queries[]', JSON.stringify({ method: 'limit', values: [limit] }))
    query.append('queries[]', JSON.stringify({ method: 'offset', values: [offset] }))

    const url = `${ENDPOINT}/databases/${DATABASE_ID}/collections/${collectionId}/documents?${query.toString()}`
    const res = await fetchWithTimeout(url, {
      // Large collection exports can be slow; bound them so a hung Appwrite
      // instance can't stall the nightly backup forever.
      timeoutMs: 60_000,
      headers: {
        'X-Appwrite-Project': PROJECT_ID,
        'X-Appwrite-Key': API_KEY,
        'Content-Type': 'application/json',
      },
    })

    if (res.status === 404) {
      return docs
    }
    if (!res.ok) {
      throw new Error(`Backup failed for collection '${collectionId}': HTTP ${res.status}`)
    }

    const data = (await res.json()) as { documents?: unknown[] }
    const batch = data.documents || []
    docs.push(...batch)
    if (batch.length < limit) break
    offset += limit
  }

  return docs
}

function pruneOldBackups(dir: string, retentionDays: number): number {
  if (!fs.existsSync(dir)) return 0
  const cutoffMs = Date.now() - retentionDays * 24 * 60 * 60 * 1000
  let removed = 0
  for (const file of fs.readdirSync(dir)) {
    if (!file.startsWith('backup-') || !file.endsWith('.json.gz')) continue
    const fullPath = path.join(dir, file)
    if (fs.statSync(fullPath).mtimeMs < cutoffMs) {
      fs.unlinkSync(fullPath)
      removed++
    }
  }
  return removed
}

async function main() {
  if (!PROJECT_ID || !API_KEY) {
    throw new Error('Missing NEXT_PUBLIC_APPWRITE_PROJECT_ID or APPWRITE_API_KEY')
  }

  fs.mkdirSync(BACKUP_DIR, { recursive: true })
  const timestamp = new Date().toISOString().replace(/[:.]/g, '-')
  const snapshot: Record<string, unknown> = {
    createdAt: new Date().toISOString(),
    databaseId: DATABASE_ID,
    collections: {},
  }

  for (const collectionId of COLLECTIONS) {
    const docs = await fetchCollection(collectionId)
    ;(snapshot.collections as Record<string, unknown[]>)[collectionId] = docs
  }

  const outFile = path.join(BACKUP_DIR, `backup-${timestamp}.json.gz`)
  const compressed = zlib.gzipSync(Buffer.from(JSON.stringify(snapshot), 'utf8'), { level: 9 })
  fs.writeFileSync(outFile, compressed)

  const pruned = pruneOldBackups(BACKUP_DIR, RETENTION_DAYS)
  // eslint-disable-next-line no-console
  console.log(`Backup written to ${outFile} (${compressed.length} bytes). Pruned ${pruned} old snapshots.`)
}

main().catch((err) => {
  console.error('[Backup Error]', err)
  process.exit(1)
})
