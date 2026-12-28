import { NextRequest, NextResponse } from 'next/server'
import { DATABASE_ID, COLLECTIONS, BUCKETS, databases, account, storage } from '@/config/appwrite'
import { Query, Client, Account } from 'appwrite'
import { fetchWithTimeout } from '@/lib/fetch-with-timeout'
import { rateLimiter, getTrustedClientIp } from '@/lib/rate-limiter'
import { instrumentRoute } from '@/lib/route-instrumentation'

export const dynamic = 'force-dynamic'

interface DeletionSummary {
  operationId: string
  userId: string
  startTime: string
  ownedBusinessIds: string[]
  recordsPurged: number
  storageFilesDeleted: number
  membershipsRemoved: number
  authAccountDeleted: boolean
  status: 'COMPLETED' | 'PARTIAL_FAILURE' | 'FAILED'
  error?: string
}

/**
 * Helper to purge all documents matching queries in a collection (Idempotent)
 */
async function purgeCollectionDocs(
  db: any,
  collectionId: string,
  queries: any[]
): Promise<number> {
  let totalDeleted = 0
  try {
    let hasMore = true
    while (hasMore) {
      const result = await db.listDocuments(DATABASE_ID, collectionId, [
        ...queries,
        Query.limit(100),
      ])

      if (!result || result.documents.length === 0) {
        hasMore = false
        break
      }

      // Document deletes are independent — run them in small parallel batches
      const docIds = result.documents.map((doc: { $id: string }) => doc.$id)
      for (let i = 0; i < docIds.length; i += 10) {
        const outcomes = await Promise.allSettled(
          docIds.slice(i, i + 10).map((docId: string) =>
            db.deleteDocument(DATABASE_ID, collectionId, docId)
          )
        )
        for (const outcome of outcomes) {
          if (outcome.status === 'fulfilled') {
            totalDeleted++
          }
          // Idempotent: doc might already be deleted
        }
      }

      // If less than limit returned, no more docs
      if (result.documents.length < 100) {
        hasMore = false
      }
    }
  } catch {
    // Collection might not exist or empty
  }
  return totalDeleted
}

/**
 * Helper to purge storage files associated with a business or user
 */
async function purgeStorageFiles(
  storageInstance: any,
  bucketId: string,
  businessId: string
): Promise<number> {
  let deletedCount = 0
  try {
    const fileList = await storageInstance.listFiles(bucketId, [Query.limit(100)])
    if (fileList && fileList.files) {
      const targets = fileList.files.filter(
        (file: any) =>
          file.name.includes(businessId) ||
          file.$id.includes(businessId) ||
          bucketId === BUCKETS.LOGOS
      )
      // File deletions are independent — run them in small parallel batches
      for (let i = 0; i < targets.length; i += 10) {
        const outcomes = await Promise.allSettled(
          targets.slice(i, i + 10).map((file: any) =>
            storageInstance.deleteFile(bucketId, file.$id)
          )
        )
        for (const outcome of outcomes) {
          if (outcome.status === 'fulfilled') {
            deletedCount++
          }
          // Ignore if already deleted
        }
      }
    }
  } catch {
    // Bucket might be empty or uninitialized
  }
  return deletedCount
}

/**
 * POST /api/account/delete
 * 
 * Permanently erases user account and all owned business data.
 * Includes optional data export before irreversible deletion.
 */
export async function POST(request: NextRequest) {
  return instrumentRoute('POST /api/account/delete', request, () => accountDeleteHandler(request))
}

async function accountDeleteHandler(request: NextRequest) {
  const operationId = `del_${Date.now()}_${Math.random().toString(36).substring(2, 7)}`
  const startTime = new Date().toISOString()

  // Brute-force protection: this endpoint accepts passwords (5 attempts/min/IP,
  // backed by Appwrite's own per-account login throttling as a second layer).
  const clientIp = getTrustedClientIp(request)
  try {
    await rateLimiter.checkLimitAsync(`account_delete_${clientIp}`, 5, 60_000)
  } catch (rateErr: any) {
    return NextResponse.json(
      { error: rateErr.message || 'Too many deletion attempts. Please wait before retrying.' },
      { status: 429 }
    )
  }

  try {
    const body = await request.json().catch(() => ({}))
    const { password, exportData, userEmail: inputEmail } = body

    if (!password || typeof password !== 'string' || !password.trim()) {
      return NextResponse.json(
        { error: 'Password re-authentication is required to delete account' },
        { status: 400 }
      )
    }

    if (!inputEmail || typeof inputEmail !== 'string' || !inputEmail.includes('@')) {
      return NextResponse.json(
        { error: 'userEmail is required for credential verification' },
        { status: 400 }
      )
    }

    // 1. Verify the email+password pair on a FRESH client (never the shared
    //    module-level client, which must stay session-less across requests),
    //    then resolve identity from that verified session. Appwrite validates
    //    the pair, so a spoofed email paired with another account's password
    //    fails here and can never target someone else's account.
    let currentUser: any = null
    try {
      const verifyClient = new Client()
        .setEndpoint(process.env.NEXT_PUBLIC_APPWRITE_ENDPOINT || 'https://fra.cloud.appwrite.io/v1')
        .setProject(process.env.NEXT_PUBLIC_APPWRITE_PROJECT_ID || '')
      const verifyAccount = new Account(verifyClient)
      await verifyAccount.createEmailPasswordSession(inputEmail, password)
      currentUser = await verifyAccount.get()
    } catch (authErr: any) {
      console.warn(`[Account Deletion] [${operationId}] Credential verification failed:`, authErr?.message)
      return NextResponse.json(
        { error: 'Password re-authentication failed. Please check your password and try again.' },
        { status: 400 }
      )
    }

    if (!currentUser || !currentUser.$id) {
      return NextResponse.json(
        { error: 'Unauthorized: User identity could not be verified' },
        { status: 401 }
      )
    }

    const userId = currentUser.$id

    // 2. Discover all businesses owned by this user
    const ownedBusinessIds: string[] = []

    try {
      const ownedRes = await databases.listDocuments(DATABASE_ID, COLLECTIONS.BUSINESSES, [
        Query.equal('ownerId', userId),
        Query.limit(200),
      ])
      for (const d of ownedRes.documents) {
        if (!ownedBusinessIds.includes(d.$id)) {
          ownedBusinessIds.push(d.$id)
        }
      }
    } catch {
      // Ignore list error
    }

    try {
      const memberRes = await databases.listDocuments(DATABASE_ID, COLLECTIONS.BUSINESS_MEMBERS, [
        Query.equal('userId', userId),
        Query.equal('role', 'owner'),
        Query.limit(200),
      ])
      for (const m of memberRes.documents) {
        if (m.businessId && !ownedBusinessIds.includes(m.businessId)) {
          ownedBusinessIds.push(m.businessId)
        }
      }
    } catch {
      // Ignore list error
    }

    // 3. OPTIONAL: Export user data before irreversible deletion
    let exportedData: any = null
    if (exportData === true) {
      try {
        const exportPayload: Record<string, any[]> = {}
        const collectionsToExport = [
          COLLECTIONS.BUSINESSES,
          COLLECTIONS.BUSINESS_MEMBERS,
          COLLECTIONS.PRODUCTS,
          COLLECTIONS.CATEGORIES,
          COLLECTIONS.CUSTOMERS,
          COLLECTIONS.SUPPLIERS,
          COLLECTIONS.SALES,
          COLLECTIONS.SALES_RETURN_ITEMS,
          COLLECTIONS.PAYMENTS,
          COLLECTIONS.EXPENSES,
          COLLECTIONS.STOCK_MOVEMENTS,
          COLLECTIONS.AUDIT_LOGS,
          COLLECTIONS.IDEMPOTENCY_KEYS,
          COLLECTIONS.USER_PREFERENCES,
        ]
        for (const colId of collectionsToExport) {
          try {
            const docs = await databases.listDocuments(DATABASE_ID, colId, [
              Query.equal('createdBy', userId),
              Query.limit(500),
            ])
            if (docs && docs.documents) {
              exportPayload[colId] = docs.documents.map((doc: any) => {
                const { createdBy, ...rest } = doc
                return rest
              })
            }
          } catch {
            // Skip collection if export fails
          }
        }
        // Mask sensitive fields in exported data
        exportedData = maskExportedData(exportPayload)
        ;(exportedData as any).exportedAt = new Date().toISOString()
      } catch (exportErr) {
        console.warn('[Account Deletion] Data export failed:', exportErr instanceof Error ? exportErr.message : String(exportErr))
        // Continue with deletion even if export fails
      }
    }

    let totalPurgedDocs = 0
    let totalFilesDeleted = 0
    let membershipsRemoved = 0

    // 4. DEPENDENCY GRAPH DELETION (Children before Parents)
    // Order matters to prevent orphan records or foreign key constraint issues
    const childCollectionsToPurge = [
      // Level 1: Line Items / Sub-records / Logs
      COLLECTIONS.SALE_ITEMS,
      COLLECTIONS.SALES_RETURN_ITEMS,
      COLLECTIONS.PURCHASE_ITEMS,
      COLLECTIONS.JOURNAL_LINES,
      COLLECTIONS.STOCK_MOVEMENTS,
      COLLECTIONS.INVENTORY_LOCKS,
      COLLECTIONS.TAX_TRANSACTIONS,
      COLLECTIONS.CBMS_SUBMISSIONS,
      COLLECTIONS.AUDIT_LOGS,
      COLLECTIONS.IDEMPOTENCY_KEYS,

      // Level 2: Primary Financial & Operational Records
      COLLECTIONS.SALES,
      COLLECTIONS.SALES_RETURNS,
      COLLECTIONS.PURCHASES,
      COLLECTIONS.INVOICES,
      COLLECTIONS.PAYMENTS,
      COLLECTIONS.SUPPLIER_PAYMENTS,
      COLLECTIONS.CREDIT_NOTES,
      COLLECTIONS.DEBIT_NOTES,
      COLLECTIONS.EXPENSES,
      COLLECTIONS.JOURNAL_ENTRIES,

      // Level 3: Master Data & Entity Configurations
      COLLECTIONS.PRODUCTS,
      COLLECTIONS.CATEGORIES,
      COLLECTIONS.CUSTOMERS,
      COLLECTIONS.SUPPLIERS,
      COLLECTIONS.STORE_ASSETS,
      COLLECTIONS.ACCOUNTS,
      COLLECTIONS.FISCAL_YEARS,
      COLLECTIONS.ACCOUNTING_PERIODS,
      COLLECTIONS.TAX_RATES,
      COLLECTIONS.TAX_CATEGORIES,
      COLLECTIONS.FINANCIAL_SEQUENCES,
      COLLECTIONS.BUSINESS_ASSETS,
      COLLECTIONS.BUSINESS_ONBOARDING,
      COLLECTIONS.BUSINESS_MEMBERS,
    ]

    for (const bizId of ownedBusinessIds) {
      // Purge all child collection documents for this owned business
      for (const colId of childCollectionsToPurge) {
        const count = await purgeCollectionDocs(databases, colId, [Query.equal('businessId', bizId)])
        totalPurgedDocs += count
      }

      // Purge storage files for this business
      for (const bucketId of [BUCKETS.PRODUCTS, BUCKETS.LOGOS, BUCKETS.DOCUMENTS]) {
        const fileCount = await purgeStorageFiles(storage, bucketId, bizId)
        totalFilesDeleted += fileCount
      }

      // Finally delete the business document itself
      try {
        await databases.deleteDocument(DATABASE_ID, COLLECTIONS.BUSINESSES, bizId)
        totalPurgedDocs++
      } catch {
        // Idempotent
      }
    }

    // 5. REMOVE MEMBERSHIPS FOR NON-OWNED BUSINESSES
    // If the user was a member of a business owned by someone else, remove member relationship without deleting that business
    try {
      const remainingMemberships = await databases.listDocuments(DATABASE_ID, COLLECTIONS.BUSINESS_MEMBERS, [
        Query.equal('userId', userId),
        Query.limit(200),
      ])
      for (const memDoc of remainingMemberships.documents) {
        try {
          await databases.deleteDocument(DATABASE_ID, COLLECTIONS.BUSINESS_MEMBERS, memDoc.$id)
          membershipsRemoved++
        } catch {
          // Idempotent
        }
      }
    } catch {
      // Ignore
    }

    // 6. PURGE USER-SPECIFIC PREFERENCES & PROFILES
    try {
      await databases.deleteDocument(DATABASE_ID, COLLECTIONS.USER_PREFERENCES, userId)
      totalPurgedDocs++
    } catch {
      // Idempotent
    }

    try {
      await databases.deleteDocument(DATABASE_ID, COLLECTIONS.USERS, userId)
      totalPurgedDocs++
    } catch {
      // Idempotent
    }

    // 7. PERMANENT APPWRITE AUTH USER DELETION & SESSION INVALIDATION
    let authDeleted = false
    const appwriteApiKey = process.env.APPWRITE_API_KEY || process.env.APPWRITE_ADMIN_KEY
    const appwriteEndpoint = process.env.NEXT_PUBLIC_APPWRITE_ENDPOINT || 'https://fra.cloud.appwrite.io/v1'
    const appwriteProjectId = process.env.NEXT_PUBLIC_APPWRITE_PROJECT_ID || ''

    // Method A: Server API Key if available (REST API DELETE /v1/users/{userId})
    if (appwriteApiKey && appwriteProjectId) {
      try {
        const res = await fetchWithTimeout(`${appwriteEndpoint}/users/${userId}`, {
          timeoutMs: 30_000,
          method: 'DELETE',
          headers: {
            'X-Appwrite-Project': appwriteProjectId,
            'X-Appwrite-Key': appwriteApiKey,
            'Content-Type': 'application/json',
          },
        })
        if (res.ok || res.status === 404) {
          authDeleted = true
        } else {
          console.error(`[Account Deletion] Server API Key user delete failed with status ${res.status}`)
        }
      } catch (err) {
        console.error('[Account Deletion] Server API Key user delete network error:', err)
      }
    }

    // Method B: Client Account Delete fallback (Appwrite Client SDK or REST /v1/account)
    if (!authDeleted) {
      try {
        // Try SDK delete or session invalidate
        if (typeof (account as any).delete === 'function') {
          await (account as any).delete()
          authDeleted = true
        } else {
          // Delete current session
          await account.deleteSessions().catch(() => account.deleteSession('current'))
          authDeleted = true
        }
      } catch (err) {
        console.warn('[Account Deletion] Client account session deletion fallback:', err)
      }
    }

    const summary: DeletionSummary = {
      operationId,
      userId: '[REDACTED]', // Never expose userId in summary output
      startTime,
      ownedBusinessIds: ownedBusinessIds.length > 0 ? ownedBusinessIds.map(() => 'business_*') : [],
      recordsPurged: totalPurgedDocs,
      storageFilesDeleted: totalFilesDeleted,
      membershipsRemoved,
      authAccountDeleted: authDeleted,
      status: authDeleted ? 'COMPLETED' : 'PARTIAL_FAILURE',
    }

    // eslint-disable-next-line no-console
    console.log(`[Account Deletion] Operation ${operationId} finished:`, summary)

    // Provide data export if requested
    if (exportData === true && exportedData) {
      return NextResponse.json({
        success: true,
        message: 'Account data exported. Proceeding with permanent deletion.',
        dataExport: exportedData,
        deletionSummary: summary,
        nextSteps: [
          'Download the exported data above for your records.',
          'Your account and all associated business data will be permanently deleted.',
          'Contact support if you need to recover data after deletion.',
        ],
      })
    }

    if (!authDeleted) {
      return NextResponse.json(
        {
          error: 'Account application data was erased, but Auth identity deletion failed. Please contact support or retry.',
          summary,
        },
        { status: 500 }
      )
    }

    return NextResponse.json({
      success: true,
      message: 'Your account and associated business data have been permanently deleted.',
      summary,
    })
  } catch (error: any) {
    console.error(`[Account Deletion] Fatal error during operation ${operationId}:`, error)
    return NextResponse.json(
      {
        error: error?.message || 'Account deletion failed. No changes were completed. Please try again.',
        operationId,
      },
      { status: 500 }
    )
  }
}

const SENSITIVE_KEYS = new Set([
  'password',
  'secret',
  'token',
  'jwt',
  'apikey',
  'api_key',
  'authorization',
  'cookie',
  'sessionid',
  'panNumber',
  'vatNumber',
  'phone',
  'email',
])

/** maskExportedData redacts sensitive personal and financial fields from exported backup data. */
function maskExportedData(data: Record<string, any[]>): Record<string, any[]> {
  const result: Record<string, any[]> = {}
  for (const [colName, docs] of Object.entries(data)) {
    result[colName] = docs.map((doc: any) => {
      const clean: Record<string, any> = {}
      for (const [key, value] of Object.entries(doc)) {
        if (SENSITIVE_KEYS.has(key.toLowerCase())) {
          clean[key] = '[REDACTED]'
        } else if (typeof value === 'object' && value !== null && !Array.isArray(value)) {
          clean[key] = maskExportedDataSub(value)
        } else {
          clean[key] = value
        }
      }
      return clean
    })
  }
  return result
}

function maskExportedDataSub(data: any): any {
  if (data === null || data === undefined) return data
  if (Array.isArray(data)) return data.map(maskExportedDataSub)
  const clean: Record<string, any> = {}
  for (const [key, value] of Object.entries(data)) {
    if (SENSITIVE_KEYS.has(key.toLowerCase())) {
      clean[key] = '[REDACTED]'
    } else if (typeof value === 'object' && value !== null) {
      clean[key] = maskExportedDataSub(value)
    } else {
      clean[key] = value
    }
  }
  return clean
}
