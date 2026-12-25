/**
 * SQL & Query Injection Prevention Helpers
 *
 * Enforces parameterized queries, strict identifier allowlisting, and safe
 * search-term sanitization. Never concatenate raw user input into SQL or queries.
 */

export interface ParameterizedQuery {
  text: string
  values: unknown[]
}

const SAFE_IDENTIFIER_RE = /^[a-zA-Z_][a-zA-Z0-9_]*$/

/**
 * Tagged template literal that turns interpolated expressions into positional
 * SQL parameters ($1, $2, ...), preventing SQL injection by construction.
 */
export function sqlQuery(
  strings: TemplateStringsArray,
  ...values: unknown[]
): ParameterizedQuery {
  let text = ''
  for (let i = 0; i < strings.length; i++) {
    text += strings[i]
    if (i < values.length) {
      text += `$${i + 1}`
    }
  }
  return { text, values }
}

/**
 * Validate a dynamic SQL column/table identifier against an explicit allowlist.
 */
export function assertSafeIdentifier(
  identifier: string,
  allowlist: readonly string[]
): string {
  if (!SAFE_IDENTIFIER_RE.test(identifier) || !allowlist.includes(identifier)) {
    throw new Error(`Unsafe query identifier rejected: '${identifier}'`)
  }
  return identifier
}

/**
 * Sanitize free-text search terms for safe use in Appwrite/database filters.
 * Strips null bytes, control chars, and limits length.
 */
export function sanitizeSearchQuery(input: string, maxLength = 120): string {
  if (!input || typeof input !== 'string') return ''
  return input
    .replace(/[\0\x08\x09\x1a\n\r"'`;\\]/g, '')
    .trim()
    .slice(0, maxLength)
}

/**
 * Detect common SQL injection signatures for defense-in-depth logging/blocking.
 */
export function containsSqlInjectionPattern(input: string): boolean {
  if (!input || typeof input !== 'string') return false
  const patterns = [
    /(\b(union|select|insert|update|delete|drop|alter|exec|execute)\b\s+[\s\S]*\b(from|into|table|where|all)\b)/i,
    /(--|\/\*|\*\/)/,
    /(\b(or|and)\b\s+['"]?\d+['"]?\s*=\s*['"]?\d+['"]?)/i,
    /;\s*(drop|delete|insert|update|alter)\b/i,
  ]
  return patterns.some((re) => re.test(input))
}
