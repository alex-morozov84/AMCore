import 'server-only'

const TRUSTED_ORIGINS = (process.env.WEB_TRUSTED_ORIGINS ?? 'http://localhost:3002')
  .split(',')
  .map((origin) => origin.trim())
  .filter(Boolean)

type OriginCheckResult = 'absent' | 'malformed' | { origin: string }

function parseOrigin(value: string): OriginCheckResult {
  try {
    return { origin: new URL(value).origin }
  } catch {
    return 'malformed'
  }
}

function resolveOrigin(request: Request): OriginCheckResult {
  const originHeader = request.headers.get('origin')
  if (originHeader) return parseOrigin(originHeader)

  const refererHeader = request.headers.get('referer')
  if (!refererHeader) return 'absent'
  return parseOrigin(refererHeader)
}

/**
 * The general web allowlist checks Origin, then Referer, and permits absent
 * headers. Absence does not prove the client is outside a browser. Site password
 * login and registration use this guard. Browser preparation checks the exact
 * frontend origin separately. See docs/auth/csrf.md.
 */
export function isTrustedOrigin(request: Request): boolean {
  const result = resolveOrigin(request)
  if (result === 'absent') return true
  if (result === 'malformed') return false
  return TRUSTED_ORIGINS.includes(result.origin)
}
