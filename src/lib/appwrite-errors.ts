/**
 * Typed Appwrite Error Guards & Helpers
 *
 * Centralizes safe inspection of unknown caught errors without resorting
 * to `catch (err: any)` throughout services and utilities.
 */

export interface AppwriteErrorLike {
  code?: number
  status?: number
  type?: string
  message?: string
}

export function isAppwriteErrorLike(err: unknown): err is AppwriteErrorLike {
  return typeof err === 'object' && err !== null
}

export function getErrorCode(err: unknown): number | undefined {
  if (!isAppwriteErrorLike(err)) return undefined
  return typeof err.code === 'number'
    ? err.code
    : typeof err.status === 'number'
      ? err.status
      : undefined
}

export function getErrorMessage(err: unknown, fallback = 'Unknown error'): string {
  if (err instanceof Error && err.message) return err.message
  if (isAppwriteErrorLike(err) && typeof err.message === 'string' && err.message) {
    return err.message
  }
  if (typeof err === 'string' && err) return err
  return fallback
}

export function isConflictError(err: unknown): boolean {
  if (!isAppwriteErrorLike(err)) return false
  return getErrorCode(err) === 409 || err.type === 'document_already_exists'
}

export function isNotFoundError(err: unknown): boolean {
  if (!isAppwriteErrorLike(err)) return false
  const message = getErrorMessage(err, '').toLowerCase()
  return (
    getErrorCode(err) === 404 ||
    err.type === 'document_not_found' ||
    message.includes('could not be found') ||
    (message.includes('document') && message.includes('not found'))
  )
}

export function isCollectionNotFoundError(err: unknown): boolean {
  if (!isAppwriteErrorLike(err)) return false
  const message = getErrorMessage(err, '').toLowerCase()
  if (err.type === 'collection_not_found' || err.type === 'database_not_found') return true
  if (getErrorCode(err) === 404 && (message.includes('collection') || message.includes('database'))) {
    return true
  }
  return message.includes('collection with the requested id could not be found')
}
