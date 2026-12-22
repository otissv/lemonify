import { describe, expect, it } from 'vitest'

import { r2Config } from './r2-config'

const SET = {
  R2_ACCOUNT_ID: 'account',
  R2_ACCESS_KEY_ID: 'id',
  R2_SECRET_ACCESS_KEY: 'secret',
  R2_BUCKET: 'lemonify',
}

describe('r2Config', () => {
  it('keeps files in the data folder when nothing, or only blanks, is set', () => {
    expect(r2Config({})).toBeNull()
    expect(r2Config({ R2_BUCKET: ' ', R2_ACCOUNT_ID: '' })).toBeNull()
  })

  it('works out the address from the account, unless one is set', () => {
    expect(r2Config(SET)).toEqual({
      endpoint: 'https://account.r2.cloudflarestorage.com',
      bucket: 'lemonify',
      accessKeyId: 'id',
      secretAccessKey: 'secret',
    })
    const endpoint = 'https://account.eu.r2.cloudflarestorage.com'
    expect(r2Config({ ...SET, R2_ENDPOINT: endpoint })?.endpoint).toBe(endpoint)
  })

  it('refuses half a configuration, naming what is missing and not what is secret', () => {
    const half = () =>
      r2Config({ R2_SECRET_ACCESS_KEY: 'hush', R2_BUCKET: 'b' })
    expect(half).toThrow(/R2_ACCOUNT_ID, R2_ACCESS_KEY_ID/)
    expect(half).not.toThrow(/hush/)
  })
})
