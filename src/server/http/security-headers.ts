const NONCE_BYTES = 16
const HSTS_MAX_AGE_SECONDS = 63_072_000

export interface SecurityHeaderOptions {
  /** The per-request nonce every server-rendered script carries. */
  nonce: string
  /** The realtime WebSocket the browser connects to (a different port). */
  realtimeUrl: string
  /** The site is served over https, so browsers may be told to stay on it. */
  secure: boolean
  /**
   * The Vite dev server injects inline scripts without a nonce and reloads
   * over its own WebSocket, so development relaxes script-src and connect-src.
   */
  development: boolean
}

/** A fresh random nonce for one response, base64 as CSP expects. */
export function createNonce(): string {
  const bytes = crypto.getRandomValues(new Uint8Array(NONCE_BYTES))
  return btoa(String.fromCharCode(...bytes))
}

function scriptSources({ nonce, development }: SecurityHeaderOptions): string {
  if (development) {
    return "'self' 'unsafe-inline' 'unsafe-eval' 'wasm-unsafe-eval'"
  }
  return `'self' 'nonce-${nonce}' 'strict-dynamic' 'wasm-unsafe-eval'`
}

function connectSources({
  realtimeUrl,
  development,
}: SecurityHeaderOptions): string {
  const { protocol, host } = new URL(realtimeUrl)
  const sources = ["'self'", `${protocol}//${host}`, 'blob:', 'data:']
  if (development) sources.push('ws:')
  return sources.join(' ')
}

/**
 * The policy for every page. Inline style attributes stay allowed because
 * React's `style` prop writes them; scripts are what CSP must lock down.
 * `wasm-unsafe-eval` lets onnxruntime-web compile its WebAssembly.
 */
function contentSecurityPolicy(options: SecurityHeaderOptions): string {
  return [
    "default-src 'self'",
    `script-src ${scriptSources(options)}`,
    "style-src 'self' 'unsafe-inline'",
    "img-src 'self' blob: data:",
    "font-src 'self' data:",
    `connect-src ${connectSources(options)}`,
    "worker-src 'self' blob:",
    "object-src 'none'",
    "base-uri 'self'",
    "form-action 'self'",
    "frame-ancestors 'none'",
  ].join('; ')
}

/** The hardening headers every response from the app carries. */
export function securityHeaders(
  options: SecurityHeaderOptions,
): Record<string, string> {
  const headers: Record<string, string> = {
    'Content-Security-Policy': contentSecurityPolicy(options),
    'X-Content-Type-Options': 'nosniff',
    'X-Frame-Options': 'DENY',
    'Referrer-Policy': 'strict-origin-when-cross-origin',
    'Cross-Origin-Opener-Policy': 'same-origin',
    'Permissions-Policy':
      'camera=(), microphone=(), geolocation=(), payment=()',
  }
  if (options.secure) {
    headers['Strict-Transport-Security'] =
      `max-age=${HSTS_MAX_AGE_SECONDS}; includeSubDomains`
  }
  return headers
}

/**
 * Adds `headers` to `response` without replacing any the response already
 * set, so a stricter policy (such as the sandbox on streamed pictures) wins.
 * The response is copied because some responses, like redirects, have
 * headers that cannot be changed.
 */
export function applySecurityHeaders(
  response: Response,
  headers: Record<string, string>,
): Response {
  const secured = new Response(response.body, response)
  for (const [name, value] of Object.entries(headers)) {
    if (!secured.headers.has(name)) secured.headers.set(name, value)
  }
  return secured
}
