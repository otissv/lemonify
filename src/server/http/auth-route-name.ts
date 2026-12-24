const AUTH_PREFIX = '/api/auth/'
const DISCOVERY_PREFIX = '/.well-known/'

/** The sign-in routes the website and agents use, each counted on its own. */
const NAMED_ROUTES: ReadonlySet<string> = new Set([
  'get-session',
  'jwks',
  'oauth2/authorize',
  'oauth2/consent',
  'oauth2/revoke',
  'oauth2/token',
  'request-password-reset',
  'reset-password',
  'send-verification-email',
  'sign-in/email',
  'sign-out',
  'sign-up/email',
  'verify-email',
])

/** The name a sign-in route has in the metrics. */
export function authRouteName(pathname: string): string {
  if (pathname.startsWith(DISCOVERY_PREFIX)) return `${DISCOVERY_PREFIX}*`
  const route = pathname.slice(AUTH_PREFIX.length)
  return NAMED_ROUTES.has(route) ? pathname : `${AUTH_PREFIX}*`
}
