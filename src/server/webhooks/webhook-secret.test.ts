// @vitest-environment node
import { describe, expect, it } from 'vitest'

import { keyFor } from '../auth/auth-secret.ts'
import {
  SecretBox,
  createWebhookSecret,
  signatureOf,
} from './webhook-secret.ts'

const KEY = keyFor('test', 's'.repeat(32))

describe('what a webhook’s messages are signed with', () => {
  it('is random, and in the form the Standard Webhooks libraries take', () => {
    const secret = createWebhookSecret()
    expect(secret).toMatch(/^whsec_[A-Za-z0-9+/]{43}=$/)
    expect(createWebhookSecret()).not.toBe(secret)
  })

  it('signs the id, the time and the body as Standard Webhooks does', () => {
    // The example of the specification’s own reference libraries.
    expect(
      signatureOf('whsec_MfKQ9r8GKYqrTwjUPD8ILPZIo2LaLaSw', {
        id: 'msg_p5jXN8AQM9LWM0D4loKWxJek',
        timestamp: 1614265330,
        body: '{"test": 2432232314}',
      }),
    ).toBe('v1,g0hM9SsE+OTPJTGt/tmIKtSyZlE3uFJELVlNIOLJ1OE=')
  })
})

describe('how it is kept', () => {
  it('can be read with the server’s own key only', () => {
    const secret = createWebhookSecret()
    const sealed = new SecretBox(KEY).seal(secret, 'hook-1')
    expect(sealed).not.toContain(secret.slice(6))
    expect(new SecretBox(KEY).open(sealed, 'hook-1')).toBe(secret)
    const other = new SecretBox(keyFor('test', 'x'.repeat(32)))
    expect(() => other.open(sealed, 'hook-1')).toThrow()
  })

  it('is different each time, and is refused when it was changed or is another webhook’s', () => {
    const box = new SecretBox(KEY)
    const secret = createWebhookSecret()
    const sealed = box.seal(secret, 'hook-1')
    expect(box.seal(secret, 'hook-1')).not.toBe(sealed)
    expect(() => box.open(sealed, 'hook-2')).toThrow()
    const bytes = Buffer.from(sealed, 'base64')
    bytes[bytes.length - 1] = (bytes.at(-1) ?? 0) ^ 1
    expect(() => box.open(bytes.toString('base64'), 'hook-1')).toThrow()
    expect(() => box.open('', 'hook-1')).toThrow()
  })
})
