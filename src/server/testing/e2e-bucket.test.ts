import { describe, expect, it } from 'vitest'

import { e2eBucket } from './e2e-bucket'

function settings(bucket: string): Record<string, string> {
  return {
    R2_ACCOUNT_ID: 'account',
    R2_ACCESS_KEY_ID: 'id',
    R2_SECRET_ACCESS_KEY: 'secret',
    R2_BUCKET: bucket,
  }
}

describe('the bucket of the end-to-end run', () => {
  it('is the one in its settings', () => {
    expect(e2eBucket(settings('lemonify-e2e')).bucket).toBe('lemonify-e2e')
  })

  it.each(['lemonify-development', 'lemonify-staging', 'lemonify-production'])(
    'is refused when it is %s, so a copied settings file cannot put real files at risk',
    (bucket) => {
      expect(() => e2eBucket(settings(bucket))).toThrow(
        new RegExp(`R2_BUCKET.*${bucket}`),
      )
    },
  )
})
