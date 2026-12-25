/**
 * Server-Only Environment Secret Accessor
 *
 * Guarantees sensitive API keys and credentials can NEVER leak into client bundles.
 * Import this module exclusively inside API routes, Server Components, or Node scripts.
 */

function assertServerOnly(): void {
  if (typeof window !== 'undefined' && process.env.NODE_ENV !== 'test') {
    throw new Error(
      'SECURITY_VIOLATION: src/lib/env-server.ts was imported in a browser bundle. ' +
        'Server API keys must remain strictly on the server.'
    )
  }
}

assertServerOnly()

export interface ServerEnvConfig {
  appwriteApiKey: string
  redisRestUrl: string
  redisRestToken: string
  otelEndpoint: string
  otelHeaders: string
  cookieSecret: string
  backupWebhookUrl: string
  isProduction: boolean
}

export function getServerEnv(): ServerEnvConfig {
  return {
    appwriteApiKey: process.env.APPWRITE_API_KEY || process.env.APPWRITE_ADMIN_KEY || '',
    redisRestUrl: process.env.REDIS_REST_URL || '',
    redisRestToken: process.env.REDIS_REST_TOKEN || '',
    otelEndpoint: process.env.OTEL_EXPORTER_OTLP_ENDPOINT || '',
    otelHeaders: process.env.OTEL_EXPORTER_OTLP_HEADERS || '',
    cookieSecret: process.env.COOKIE_SECRET || '',
    backupWebhookUrl: process.env.BACKUP_WEBHOOK_URL || '',
    isProduction: process.env.NODE_ENV === 'production',
  }
}

/**
 * Retrieve a required server-only secret by environment variable name.
 * Rejects any variable prefixed with `NEXT_PUBLIC_`.
 */
export function requireServerSecret(name: string): string {
  if (name.startsWith('NEXT_PUBLIC_')) {
    throw new Error(
      `SECURITY_VIOLATION: '${name}' is prefixed with NEXT_PUBLIC_ and cannot be treated as a server secret.`
    )
  }

  const value = process.env[name]
  if (!value || !value.trim()) {
    throw new Error(`Missing required server environment variable: ${name}`)
  }
  return value.trim()
}
