/**
 * Standard API Pagination Utilities
 *
 * Enforces bounded page sizes across all list endpoints to prevent
 * unbounded database scans and oversized HTTP responses.
 */

export const DEFAULT_PAGE_SIZE = 25
export const MAX_PAGE_SIZE = 100

export interface PaginationParams {
  page: number
  limit: number
  offset: number
  cursor?: string
}

export interface PaginationMeta {
  page: number
  limit: number
  total: number
  totalPages: number
  hasNextPage: boolean
  hasPrevPage: boolean
  nextCursor: string | null
}

export interface PaginatedResponse<T> {
  data: T[]
  pagination: PaginationMeta
}

/**
 * Safely parse and clamp pagination query parameters from a URL or Record.
 */
export function parsePaginationParams(
  input: URLSearchParams | Record<string, string | string[] | undefined>,
  defaults: { limit?: number; maxLimit?: number } = {}
): PaginationParams {
  const defaultLimit = defaults.limit ?? DEFAULT_PAGE_SIZE
  const maxLimit = defaults.maxLimit ?? MAX_PAGE_SIZE

  const read = (key: string): string | undefined => {
    if (input instanceof URLSearchParams) {
      return input.get(key) ?? undefined
    }
    const value = input[key]
    return Array.isArray(value) ? value[0] : value
  }

  const rawPage = Number.parseInt(read('page') || '1', 10)
  const rawLimit = Number.parseInt(read('limit') || String(defaultLimit), 10)
  const cursor = read('cursor')?.trim() || undefined

  const page = Number.isFinite(rawPage) && rawPage > 0 ? rawPage : 1
  const limit = Number.isFinite(rawLimit) && rawLimit > 0
    ? Math.min(rawLimit, maxLimit)
    : defaultLimit
  const offset = (page - 1) * limit

  return { page, limit, offset, cursor }
}

/**
 * Build a standardized paginated response envelope.
 */
export function buildPaginatedResponse<T>(
  items: T[],
  total: number,
  params: Pick<PaginationParams, 'page' | 'limit'>,
  getCursor?: (item: T) => string
): PaginatedResponse<T> {
  const safeTotal = Math.max(0, total)
  const totalPages = Math.max(1, Math.ceil(safeTotal / params.limit))
  const hasNextPage = params.page < totalPages
  const hasPrevPage = params.page > 1
  const lastItem = items.length > 0 ? items[items.length - 1] : undefined
  const nextCursor = hasNextPage && lastItem && getCursor ? getCursor(lastItem) : null

  return {
    data: items,
    pagination: {
      page: params.page,
      limit: params.limit,
      total: safeTotal,
      totalPages,
      hasNextPage,
      hasPrevPage,
      nextCursor,
    },
  }
}

/**
 * Paginate an in-memory array safely.
 */
export function paginateArray<T>(
  items: T[],
  params: Pick<PaginationParams, 'page' | 'limit'>,
  getCursor?: (item: T) => string
): PaginatedResponse<T> {
  const offset = (params.page - 1) * params.limit
  const slice = items.slice(offset, offset + params.limit)
  return buildPaginatedResponse(slice, items.length, params, getCursor)
}
