import {
  createCipheriv,
  createDecipheriv,
  createHmac,
  randomBytes,
} from 'node:crypto'

const SECRET_PREFIX = 'whsec_'
const SECRET_BYTES = 32
const SIGNATURE_VERSION = 'v1'
const CIPHER = 'aes-256-gcm'
const NONCE_BYTES = 12
const TAG_BYTES = 16

export type SignedMessage = {
  id: string
  /** When it is sent, in seconds. */
  timestamp: number
  body: string
}

/** A new secret, written as the Standard Webhooks libraries take it. */
export function createWebhookSecret(): string {
  return SECRET_PREFIX + randomBytes(SECRET_BYTES).toString('base64')
}

/** The `webhook-signature` of a message, by the Standard Webhooks specification. */
export function signatureOf(
  secret: string,
  { id, timestamp, body }: SignedMessage,
): string {
  const key = Buffer.from(secret.slice(SECRET_PREFIX.length), 'base64')
  const signature = createHmac('sha256', key)
    .update(`${id}.${timestamp}.${body}`)
    .digest('base64')
  return `${SIGNATURE_VERSION},${signature}`
}

/**
 * Keeps secrets the server must read again, unlike an API key, whose hash is
 * enough: a copy of the database alone signs nothing. Each is bound to the
 * webhook it is for, so one cannot be put in another's place.
 */
export class SecretBox {
  readonly #key: Uint8Array

  constructor(key: Uint8Array) {
    this.#key = key
  }

  seal(secret: string, webhookId: string): string {
    const nonce = randomBytes(NONCE_BYTES)
    const cipher = createCipheriv(CIPHER, this.#key, nonce)
    cipher.setAAD(Buffer.from(webhookId))
    const sealed = Buffer.concat([
      cipher.update(secret, 'utf8'),
      cipher.final(),
    ])
    return Buffer.concat([nonce, cipher.getAuthTag(), sealed]).toString(
      'base64',
    )
  }

  /** Fails when it was sealed with another key, for another webhook, or changed since. */
  open(sealed: string, webhookId: string): string {
    const bytes = Buffer.from(sealed, 'base64')
    const nonce = bytes.subarray(0, NONCE_BYTES)
    const tag = bytes.subarray(NONCE_BYTES, NONCE_BYTES + TAG_BYTES)
    const decipher = createDecipheriv(CIPHER, this.#key, nonce, {
      authTagLength: TAG_BYTES,
    })
    decipher.setAAD(Buffer.from(webhookId))
    decipher.setAuthTag(tag)
    const secret = decipher.update(bytes.subarray(NONCE_BYTES + TAG_BYTES))
    return Buffer.concat([secret, decipher.final()]).toString('utf8')
  }
}
