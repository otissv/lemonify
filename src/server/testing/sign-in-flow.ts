import { createHash, randomBytes } from 'node:crypto'

/** The cookies an answer set, as the browser would send them back. */
export function cookiesOf(response: Response): string {
  const pairs: string[] = []
  for (const entry of response.headers.getSetCookie()) {
    pairs.push(entry.split(';')[0] ?? '')
  }
  return pairs.join('; ')
}

/** The two halves of PKCE: what an agent keeps, and what it sends when it asks. */
export function pkcePair(): { verifier: string; challenge: string } {
  const verifier = randomBytes(32).toString('base64url')
  const challenge = createHash('sha256').update(verifier).digest('base64url')
  return { verifier, challenge }
}
