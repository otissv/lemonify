import { bearerToken } from '@/features/api-keys/bearer-token'
import { API_PREFIX } from '@/features/api/api-address'

const SAFE_METHODS = new Set(['GET', 'HEAD', 'OPTIONS'])

/**
 * Whether a request must come from this website itself: one that changes
 * something, and could have been sent by a page of another site with the
 * person's cookie. The API never looks at the cookie of a request with a key,
 * and no browser adds a key by itself, so that one cannot be forged.
 */
export function needsOriginCheck({ method, url, headers }: Request): boolean {
  if (SAFE_METHODS.has(method)) return false
  const isApi = new URL(url).pathname.startsWith(`${API_PREFIX}/`)
  return !isApi || bearerToken(headers) === null
}
