import { databases, DATABASE_ID } from '@/config/appwrite'
import { validateAppwriteConfig } from '@/lib/appwrite'
import { cache, isServerCacheEnabled } from '@/lib/cache'
import { ID, Query, Models, Permission, Role } from 'appwrite'
import { sanitizeAppwriteDocId } from '@/lib/utils'

export const SYSTEM_TENANT_ID = '__SYSTEM_INTERNAL_PRIVILEGED_ACTOR__'

export const CRITICAL_FINANCIAL_FIELDS = new Set<string>([
  'total',
  'subtotal',
  'paidamount',
  'dueamount',
  'tax',
  'vatamount',
  'taxableamount',
  'unitprice',
  'purchaseprice',
  'sellingprice',
  'costprice',
  'stockquantity',
  'quantity',
  'discount',
  'changeamount',
  'balance',
  'totaldue',
  'totalpaid',
  'totalpurchases',
  'amount',
  'totalrefund',
  'debit',
  'credit',
])

export const REQUIRED_BUSINESS_FIELDS = new Set<string>([
  'businessid',
  'customerid',
  'supplierid',
  'productid',
  'saleid',
  'purchaseid',
  'invoiceid',
  'createdby',
  'paymentmethod',
  'status',
])

/**
 * Base Service Class
 * 
 * Provides common database operations with built-in tenant isolation and secure permissions.
 * All business-specific services extend this class.
 * 
 * Tenant isolation is enforced through multiple boundary mechanisms:
 * 1. Automatic businessId filtering in list/query operations
 * 2. BusinessId verification in getById/update/delete operations
 * 3. Secure Appwrite role permissions per document (No public Role.any() access)
 */
export abstract class BaseService {
  protected collectionId: string

  constructor(collectionId: string) {
    this.collectionId = collectionId
  }

  protected isCriticalOrRequiredField(fieldName: string): boolean {
    const normalized = fieldName.toLowerCase()
    return CRITICAL_FINANCIAL_FIELDS.has(normalized) || REQUIRED_BUSINESS_FIELDS.has(normalized)
  }

  protected isSystemContext(businessId: string): boolean {
    return Boolean(businessId && businessId === SYSTEM_TENANT_ID)
  }

  protected mapDocument<T>(doc: Models.Document): T {
    return doc as unknown as T
  }

  protected mapDocuments<T>(docs: Models.Document[]): T[] {
    return docs as unknown as T[]
  }

  /**
   * Create a new document with secure Appwrite permissions
   */
  async create<T>(
    data: any,
    businessId: string,
    userId?: string,
    permissions?: string[],
    customId?: string
  ): Promise<T> {
    validateAppwriteConfig()
    const { $id, $createdAt, $updatedAt, $databaseId, $collectionId, $permissions, ...cleanData } = data || {}

    const collectionsWithUpdatedAt = new Set<string>([
      'users',
      'businesses',
      'categories',
      'products',
      'customers',
      'expenses',
      'suppliers',
      'purchases',
      'sales_returns',
      'credit_notes',
      'debit_notes',
      'store_assets',
      'accounts',
      'journal_entries',
      'journal_lines',
      'fiscal_years',
      'accounting_periods',
      'tax_rates',
      'tax_categories',
      'tax_transactions',
      'cbms_submissions',
      'audit_logs',
    ])

    const collectionsWithCreatedAt = new Set<string>([
      'users',
      'businesses',
      'business_members',
      'categories',
      'products',
      'stock_movements',
      'customers',
      'sales',
      'invoices',
      'expenses',
      'payments',
      'suppliers',
      'purchases',
      'purchase_items',
      'supplier_payments',
      'sales_returns',
      'sales_return_items',
      'credit_notes',
      'debit_notes',
      'store_assets',
      'accounts',
      'journal_entries',
      'journal_lines',
      'fiscal_years',
      'accounting_periods',
      'tax_rates',
      'tax_categories',
      'tax_transactions',
      'cbms_submissions',
      'audit_logs',
    ])

    const documentData: any = {
      ...cleanData,
    }

    if (this.collectionId === 'expenses') {
      if (documentData.title && !documentData.description) {
        documentData.description = documentData.title
      }
      delete documentData.title
    }

    if (this.collectionId === 'sales') {
      delete documentData.discountType
      delete documentData.discountValue
      delete documentData.taxableAmount
      delete documentData.vatEnabled
      delete documentData.vatRate
      delete documentData.taxRate
      delete documentData.changeAmount
    }

    if (this.collectionId === 'sales_returns') {
      if (!documentData.returnDate) {
        documentData.returnDate = new Date().toISOString()
      }
      if (documentData.totalAmount === undefined) {
        documentData.totalAmount = documentData.totalRefund ?? documentData.subtotal ?? 0
      }
    }

    if (collectionsWithCreatedAt.has(this.collectionId) || cleanData.createdAt !== undefined) {
      documentData.createdAt = cleanData.createdAt || new Date().toISOString()
    }

    if (collectionsWithUpdatedAt.has(this.collectionId) || cleanData.updatedAt !== undefined) {
      documentData.updatedAt = cleanData.updatedAt || new Date().toISOString()
    }

    if (userId && !documentData.createdBy) {
      documentData.createdBy = userId
    }

    // Only add businessId if it's not a system-level entity
    if (!this.isSystemContext(businessId)) {
      documentData.businessId = businessId
    }

    // Secure Appwrite permissions: NEVER use public Role.any() or broad Role.users() for business data
    if (!permissions && !userId) {
      throw new Error('Security Error: Document creation requires a valid userId or explicit permission target. Broad Role.users() fallback is prohibited.')
    }

    const secureTarget = userId ? Role.user(userId) : Role.team(businessId)
    const docPermissions = permissions || [
      Permission.read(secureTarget),
      Permission.update(secureTarget),
      Permission.delete(secureTarget),
    ]

    let attempts = 0
    while (attempts < 5) {
      try {
        const docId = customId ? sanitizeAppwriteDocId(customId) : ID.unique()
        const createdDoc = await databases.createDocument(
          DATABASE_ID,
          this.collectionId,
          docId,
          documentData,
          docPermissions
        )
        // New document may appear in cached lists (get key can't exist yet)
        await this.invalidateReadCache(businessId)
        return this.mapDocument<T>(createdDoc)
      } catch (err: any) {
        if (err?.message && err.message.includes('Unknown attribute')) {
          const match = err.message.match(/Unknown attribute:\s*"([^"]+)"/i)
          if (match && match[1] && documentData[match[1]] !== undefined) {
            const fieldName = match[1]
            const lowerField = fieldName.toLowerCase()
            let isSafelyAliased = false

            // Ensure field values are preserved on aliases/fallbacks before checking
            if (lowerField === 'vatamount') {
              if (documentData.tax === undefined && documentData.vatAmount !== undefined) {
                documentData.tax = documentData.vatAmount
              }
              if (documentData.tax !== undefined) {
                isSafelyAliased = true
              }
            } else if (lowerField === 'tax') {
              if (documentData.vatAmount === undefined && documentData.tax !== undefined) {
                documentData.vatAmount = documentData.tax
              }
              if (documentData.vatAmount !== undefined) {
                isSafelyAliased = true
              }
            } else if (lowerField === 'dueamount') {
              if (documentData.totalDue === undefined && documentData.dueAmount !== undefined) {
                documentData.totalDue = documentData.dueAmount
              }
              if (documentData.totalDue !== undefined) {
                isSafelyAliased = true
              }
            } else if (lowerField === 'totaldue') {
              if (documentData.dueAmount === undefined && documentData.totalDue !== undefined) {
                documentData.dueAmount = documentData.totalDue
              }
              if (documentData.dueAmount !== undefined) {
                isSafelyAliased = true
              }
            } else if (lowerField === 'customerid') {
              // customerId may be empty/optional on walk-in transactions or unprovisioned legacy collections
              if (!documentData.customerId || String(documentData.customerId).trim() === '' || this.collectionId === 'sales_returns') {
                isSafelyAliased = true
              }
            }

            if (!isSafelyAliased && this.isCriticalOrRequiredField(fieldName)) {
              throw new Error(`Infrastructure/Schema Error: Critical financial or required attribute "${fieldName}" is not provisioned in Appwrite collection "${this.collectionId}". Database schema update required.`)
            }

            console.warn(`[BaseService] Attribute "${fieldName}" is not provisioned in collection "${this.collectionId}". ${isSafelyAliased ? 'Field is safely aliased.' : 'Stripping optional field.'} Retrying operation.`)
            delete documentData[fieldName]
            attempts++
            continue
          }
        }
        if (
          err?.code === 404 ||
          (err?.message &&
            (err.message.includes('could not be found') ||
              err.message.includes('Collection with the requested ID') ||
              err.message.includes('collection_not_found')))
        ) {
          throw new Error(`Collection '${this.collectionId}' was not found in Appwrite project. Please run 'npx tsx scripts/setup-appwrite.ts' or provision the collection '${this.collectionId}' in Appwrite Console.`)
        }
        throw err
      }
    }

    throw new Error(`Failed to create document in ${this.collectionId}: max retries exceeded`)
  }

  // ── Read-through cache (Redis when configured, bounded LRU otherwise) ──

  private readCacheKey(id: string, businessId: string): string {
    return `svc:get:${this.collectionId}:${businessId}:${id}`
  }

  private listCacheKey(businessId: string, queries: any[]): string {
    const queryKey = queries
      .map((q) => (typeof q === 'string' ? q : JSON.stringify(q)))
      .join('|')
    return `svc:list:${this.collectionId}:${businessId}:${queryKey}`
  }

  /**
   * Invalidate the cached read for one document plus this tenant's cached lists
   * in this collection after a successful mutation. Best-effort: TTL is the
   * backstop for write paths that bypass BaseService.
   */
  private async invalidateReadCache(businessId: string, id?: string): Promise<void> {
    if (!isServerCacheEnabled()) return
    try {
      if (id) {
        await cache.delete(this.readCacheKey(id, businessId))
      }
      await cache.invalidatePrefix(`svc:list:${this.collectionId}:${businessId}:`)
    } catch {
      // Invalidation is best-effort; stale entries expire via TTL
    }
  }

  /**
   * Get a document by ID with tenant isolation verification
   */
  async getById<T>(id: string, businessId: string): Promise<T> {
    validateAppwriteConfig()
    const fetchDocument = async (): Promise<T> => {
      const document = await databases.getDocument(
        DATABASE_ID,
        this.collectionId,
        id
      )

      // Verify tenant isolation for business-scoped collections
      if (!this.isSystemContext(businessId) && document.businessId !== businessId) {
        throw new Error(`Tenant Isolation Violation: Access denied to document ${id} for business ${businessId}`)
      }

      return this.mapDocument<T>(document)
    }

    // Key includes businessId so tenants can never read each other's cache entries;
    // isolation violations throw inside the factory and are therefore never cached.
    return isServerCacheEnabled()
      ? cache.getOrSet(this.readCacheKey(id, businessId), fetchDocument)
      : fetchDocument()
  }

  /**
   * List all documents for a business with tenant isolation query injection
   */
  async list<T>(businessId: string, queries: any[] = []): Promise<T[]> {
    // Appwrite's default page size is 25: without an explicit limit, list()
    // silently truncated results. Default to 500 (listAll's page size) instead.
    const hasLimit = queries.some(
      (q) =>
        (typeof q === 'string' && q.includes('"method":"limit"')) ||
        (typeof q === 'object' && q !== null && (q as any).method === 'limit')
    )
    const effectiveQueries = hasLimit ? queries : [...queries, Query.limit(500)]

    const fetchList = async (): Promise<T[]> => {
      try {
        validateAppwriteConfig()
        if (this.isSystemContext(businessId)) {
          const result = await databases.listDocuments(
            DATABASE_ID,
            this.collectionId,
            effectiveQueries
          )
          return this.mapDocuments<T>(result.documents)
        }

        const tenantQueries = [Query.equal('businessId', businessId), ...effectiveQueries]
        const result = await databases.listDocuments(
          DATABASE_ID,
          this.collectionId,
          tenantQueries
        )
        return this.mapDocuments<T>(result.documents)
      } catch (err: any) {
        if (
          err?.code === 401 ||
          err?.code === 403 ||
          (err?.message && (err.message.includes('unauthorized') || err.message.includes('Missing scopes')))
        ) {
          const { ForbiddenError } = await import('@/lib/security');
          throw new ForbiddenError(`Access collection '${this.collectionId}'`, 'unauthenticated');
        }

        if (
          err?.code === 404 ||
          (err?.message &&
            (err.message.includes('could not be found') ||
              err.message.includes('Collection with the requested ID') ||
              err.message.includes('collection_not_found')))
        ) {
          throw new Error(`Infrastructure Error: Collection '${this.collectionId}' is missing or uninitialized in database '${DATABASE_ID}'. Database schema update required.`)
        }
        throw err
      }
    }

    // Key includes tenant + full query shape, so entries can never cross tenants;
    // errors propagate from the factory and are never cached.
    return isServerCacheEnabled()
      ? cache.getOrSet(this.listCacheKey(businessId, effectiveQueries), fetchList)
      : fetchList()
  }

  /**
   * List a bounded page of documents for a business with total count and pagination metadata.
   */
  async listPaginated<T extends Models.Document>(
    businessId: string,
    options: { page?: number; limit?: number; cursor?: string; queries?: any[] } = {}
  ): Promise<{
    data: T[]
    pagination: {
      page: number
      limit: number
      total: number
      totalPages: number
      hasNextPage: boolean
      hasPrevPage: boolean
      nextCursor: string | null
    }
  }> {
    validateAppwriteConfig()
    const { DEFAULT_PAGE_SIZE, MAX_PAGE_SIZE, buildPaginatedResponse } = await import('@/lib/pagination')
    const page = Number.isFinite(options.page) && (options.page as number) > 0 ? Math.floor(options.page as number) : 1
    const rawLimit = Number.isFinite(options.limit) && (options.limit as number) > 0 ? Math.floor(options.limit as number) : DEFAULT_PAGE_SIZE
    const limit = Math.min(rawLimit, MAX_PAGE_SIZE)
    const offset = (page - 1) * limit

    const baseQueries = options.queries ? [...options.queries] : []
    const pageQueries = [
      ...(this.isSystemContext(businessId) ? [] : [Query.equal('businessId', businessId)]),
      ...baseQueries,
      Query.limit(limit),
      ...(options.cursor ? [Query.cursorAfter(options.cursor)] : [Query.offset(offset)]),
    ]

    const result = await databases.listDocuments(
      DATABASE_ID,
      this.collectionId,
      pageQueries
    )

    return buildPaginatedResponse(
      this.mapDocuments<T>(result.documents),
      result.total,
      { page, limit },
      (doc) => doc.$id
    )
  }

  /**
   * Fetch all documents for a business, bypassing limit restrictions by using cursor pagination
   */
  async listAll<T extends Models.Document>(businessId: string, queries: any[] = []): Promise<T[]> {
    const allDocuments: T[] = []
    let cursor: string | null = null
    const limit = 500 // Max limit for Appwrite is 5000, 500 is safer for large payloads

    while (true) {
      const pageQueries = [...queries, Query.limit(limit)]
      if (cursor) {
        pageQueries.push(Query.cursorAfter(cursor))
      }

      const pageDocs = await this.list<T>(businessId, pageQueries)
      if (pageDocs.length === 0) break

      allDocuments.push(...pageDocs)

      if (pageDocs.length < limit) break
      cursor = pageDocs[pageDocs.length - 1].$id
    }

    return allDocuments
  }

  /**
   * Update a document with tenant isolation verification
   */
  async update<T>(id: string, data: any, businessId: string): Promise<T> {
    validateAppwriteConfig()
    // Verify tenant isolation before update (getById will throw if businessId doesn't match)
    if (!this.isSystemContext(businessId)) {
      await this.getById(id, businessId)
    }

    const { $id, $createdAt, $updatedAt, $databaseId, $collectionId, $permissions, ...cleanData } = data || {}

    const collectionsWithUpdatedAt = new Set<string>([
      'users',
      'businesses',
      'categories',
      'products',
      'customers',
      'expenses',
      'suppliers',
      'purchases',
      'sales_returns',
    ])

    const updatePayload = { ...cleanData }

    // Prevent changing businessId to prevent tenant movement
    delete updatePayload.businessId

    if (this.collectionId === 'expenses') {
      if (updatePayload.title && !updatePayload.description) {
        updatePayload.description = updatePayload.title
      }
      delete updatePayload.title
    }

    if (collectionsWithUpdatedAt.has(this.collectionId)) {
      updatePayload.updatedAt = new Date().toISOString()
    }

    let attempts = 0
    while (attempts < 5) {
      try {
        const updatedDoc = await databases.updateDocument(
          DATABASE_ID,
          this.collectionId,
          id,
          updatePayload
        )
        await this.invalidateReadCache(businessId, id)
        return this.mapDocument<T>(updatedDoc)
      } catch (err: any) {
        if (err?.message && err.message.includes('Unknown attribute')) {
          const match = err.message.match(/Unknown attribute:\s*"([^"]+)"/i)
          if (match && match[1] && updatePayload[match[1]] !== undefined) {
            const fieldName = match[1]
            const lowerField = fieldName.toLowerCase()
            let isSafelyAliased = false

            // Ensure field values are preserved on aliases/fallbacks before checking
            if (lowerField === 'vatamount') {
              if (updatePayload.tax === undefined && updatePayload.vatAmount !== undefined) {
                updatePayload.tax = updatePayload.vatAmount
              }
              if (updatePayload.tax !== undefined) {
                isSafelyAliased = true
              }
            } else if (lowerField === 'tax') {
              if (updatePayload.vatAmount === undefined && updatePayload.tax !== undefined) {
                updatePayload.vatAmount = updatePayload.tax
              }
              if (updatePayload.vatAmount !== undefined) {
                isSafelyAliased = true
              }
            } else if (lowerField === 'dueamount') {
              if (updatePayload.totalDue === undefined && updatePayload.dueAmount !== undefined) {
                updatePayload.totalDue = updatePayload.dueAmount
              }
              if (updatePayload.totalDue !== undefined) {
                isSafelyAliased = true
              }
            } else if (lowerField === 'totaldue') {
              if (updatePayload.dueAmount === undefined && updatePayload.totalDue !== undefined) {
                updatePayload.dueAmount = updatePayload.totalDue
              }
              if (updatePayload.dueAmount !== undefined) {
                isSafelyAliased = true
              }
            }

            if (!isSafelyAliased && this.isCriticalOrRequiredField(fieldName)) {
              throw new Error(`Infrastructure/Schema Error: Critical financial or required attribute "${fieldName}" is not provisioned in Appwrite collection "${this.collectionId}". Database schema update required.`)
            }

            console.warn(`[BaseService] Attribute "${fieldName}" is not provisioned in collection "${this.collectionId}". ${isSafelyAliased ? 'Field is safely aliased.' : 'Stripping optional field.'} Retrying operation.`)
            delete updatePayload[fieldName]
            attempts++
            continue
          }
        }
        throw err
      }
    }

    throw new Error(`Failed to update document in ${this.collectionId}: max retries exceeded`)
  }


  /**
   * Delete a document with tenant isolation verification
   */
  async delete(id: string, businessId: string): Promise<boolean> {
    validateAppwriteConfig()
    // Verify tenant isolation before delete
    if (!this.isSystemContext(businessId)) {
      await this.getById(id, businessId)
    }

    await databases.deleteDocument(
      DATABASE_ID,
      this.collectionId,
      id
    )

    await this.invalidateReadCache(businessId, id)
    return true
  }
}
