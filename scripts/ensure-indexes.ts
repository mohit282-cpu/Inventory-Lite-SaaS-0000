/**
 * Idempotent Appwrite Database Index Provisioner
 *
 * Creates indexes on high-traffic filter/sort attributes so queries remain
 * fast as collections scale. Safe to re-run (ignores HTTP 409 already-exists).
 *
 * Usage:
 *   APPWRITE_API_KEY=... NEXT_PUBLIC_APPWRITE_PROJECT_ID=... npx tsx scripts/ensure-indexes.ts
 */

const ENDPOINT = (process.env.NEXT_PUBLIC_APPWRITE_ENDPOINT || 'https://cloud.appwrite.io/v1').replace(/\/+$/, '')
const PROJECT_ID = process.env.NEXT_PUBLIC_APPWRITE_PROJECT_ID || ''
const DATABASE_ID = process.env.NEXT_PUBLIC_APPWRITE_DATABASE_ID || 'inventory_lite_db'
const API_KEY = process.env.APPWRITE_API_KEY || ''

interface IndexSpec {
  collection: string
  key: string
  type: 'key' | 'unique' | 'fulltext'
  attributes: string[]
}

const INDEXES: IndexSpec[] = [
  { collection: 'products', key: 'idx_products_biz', type: 'key', attributes: ['businessId'] },
  { collection: 'products', key: 'idx_products_biz_sku', type: 'key', attributes: ['businessId', 'sku'] },
  { collection: 'products', key: 'idx_products_biz_barcode', type: 'key', attributes: ['businessId', 'barcode'] },
  { collection: 'customers', key: 'idx_customers_biz', type: 'key', attributes: ['businessId'] },
  { collection: 'customers', key: 'idx_customers_biz_phone', type: 'key', attributes: ['businessId', 'phone'] },
  { collection: 'sales', key: 'idx_sales_biz_created', type: 'key', attributes: ['businessId', 'createdAt'] },
  { collection: 'sales', key: 'idx_sales_biz_customer', type: 'key', attributes: ['businessId', 'customerId'] },
  { collection: 'sales', key: 'idx_sales_biz_status', type: 'key', attributes: ['businessId', 'status'] },
  { collection: 'invoices', key: 'idx_invoices_biz_created', type: 'key', attributes: ['businessId', 'createdAt'] },
  { collection: 'stock_movements', key: 'idx_stock_biz_product', type: 'key', attributes: ['businessId', 'productId'] },
  { collection: 'expenses', key: 'idx_expenses_biz_created', type: 'key', attributes: ['businessId', 'createdAt'] },
  { collection: 'business_members', key: 'idx_members_user_biz', type: 'key', attributes: ['userId', 'businessId'] },
  { collection: 'audit_logs', key: 'idx_audit_biz_created', type: 'key', attributes: ['businessId', 'createdAt'] },
]

async function ensureIndex(spec: IndexSpec): Promise<void> {
  const url = `${ENDPOINT}/databases/${DATABASE_ID}/collections/${spec.collection}/indexes`
  const res = await fetch(url, {
    method: 'POST',
    headers: {
      'X-Appwrite-Project': PROJECT_ID,
      'X-Appwrite-Key': API_KEY,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({
      key: spec.key,
      type: spec.type,
      attributes: spec.attributes,
    }),
  })

  if (res.status === 409) {
    // eslint-disable-next-line no-console
    console.log(`[SKIP] ${spec.collection}.${spec.key} already exists`)
    return
  }
  if (!res.ok) {
    const text = await res.text()
    console.warn(`[WARN] ${spec.collection}.${spec.key}: HTTP ${res.status} — ${text}`)
    return
  }
  // eslint-disable-next-line no-console
  console.log(`[CREATED] ${spec.collection}.${spec.key} (${spec.attributes.join(', ')})`)
}

async function main() {
  if (!PROJECT_ID || !API_KEY) {
    throw new Error('Missing NEXT_PUBLIC_APPWRITE_PROJECT_ID or APPWRITE_API_KEY')
  }
  for (const spec of INDEXES) {
    await ensureIndex(spec)
  }
}

main().catch((err) => {
  console.error('[Index Provision Error]', err)
  process.exit(1)
})
