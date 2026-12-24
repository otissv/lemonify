// @vitest-environment node
import { createHmac, timingSafeEqual } from 'node:crypto'

import { describe, expect, it } from 'vitest'

import { API_GUIDE } from '@/features/api-docs/api-guide'
import { webhookMessageSchema } from '@/features/webhooks/webhook'

import { createWebhookSecret, signatureOf } from './webhook-secret.ts'

type Check = (
  headers: Record<string, string>,
  body: string,
  secret: string,
) => boolean

function codeOf(index: number): string {
  const blocks = API_GUIDE.find(({ id }) => id === 'webhooks')?.blocks ?? []
  const code: string[] = []
  for (const block of blocks) if (block.kind === 'code') code.push(block.code)
  return code[index] ?? ''
}

/** The guide's own code, as an app would have it. */
function documentedCheck(): Check {
  const code = codeOf(1).replace(/^import .*$/m, '')
  return new Function(
    'createHmac',
    'timingSafeEqual',
    `${code}; return isFromLemonify`,
  )(createHmac, timingSafeEqual) as Check
}

describe('what the guide says of webhooks', () => {
  it('shows a message as it is sent', () => {
    const message: unknown = JSON.parse(codeOf(0))
    expect(webhookMessageSchema.parse(message)).toEqual(message)
  })

  it('has a check that takes our messages and no others', () => {
    const isFromLemonify = documentedCheck()
    const secret = createWebhookSecret()
    const now = Math.floor(Date.now() / 1000)
    const body = '{"é":1}'
    const headersAt = (timestamp: number) => ({
      'webhook-id': 'm1',
      'webhook-timestamp': String(timestamp),
      'webhook-signature': signatureOf(secret, { id: 'm1', timestamp, body }),
    })
    expect(isFromLemonify(headersAt(now), body, secret)).toBe(true)
    expect(isFromLemonify(headersAt(now), '{"é":2}', secret)).toBe(false)
    expect(isFromLemonify(headersAt(now), body, createWebhookSecret())).toBe(
      false,
    )
    expect(isFromLemonify(headersAt(now - 600), body, secret)).toBe(false)
    expect(isFromLemonify({}, body, secret)).toBe(false)
  })
})
