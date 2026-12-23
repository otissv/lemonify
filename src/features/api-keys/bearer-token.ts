const BEARER = /^bearer +(\S.*)$/i

/**
 * The API key a request carries, or null when it carries none. A browser never
 * sends one by itself, as it does a cookie, or the name and password of a proxy
 * in front of the website, which have the same header and are passed over.
 */
export function bearerToken(headers: Headers): string | null {
  return BEARER.exec(headers.get('Authorization') ?? '')?.[1]?.trim() ?? null
}
