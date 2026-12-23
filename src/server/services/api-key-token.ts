import { createHash, randomBytes } from 'node:crypto'

/** Every key starts with it, so one that leaks is known for what it is, by people and by secret scanners. */
const PREFIX = 'lemonify_'
const RANDOM_BYTES = 32
/** How much of the key is kept to tell which it is: too little to guess the rest from. */
const START_LENGTH = PREFIX.length + 4
const TOKEN = new RegExp(`^${PREFIX}[A-Za-z0-9_-]{43}$`)

export type ApiKeyToken = {
  /** The key itself. */
  token: string
  tokenHash: string
  start: string
}

/**
 * The key is as random as a hash is long, so a plain hash cannot be guessed
 * back; a slow one, as passwords need, would only slow every request.
 */
export function hashOfToken(token: string): string {
  return createHash('sha256').update(token).digest('hex')
}

export function createToken(): ApiKeyToken {
  const token = PREFIX + randomBytes(RANDOM_BYTES).toString('base64url')
  return {
    token,
    tokenHash: hashOfToken(token),
    start: token.slice(0, START_LENGTH),
  }
}

/** Whether it has the form of a key, so nothing else is looked up. */
export function isToken(value: string): boolean {
  return TOKEN.test(value)
}
