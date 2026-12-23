import { describe, expect, it } from 'vitest'

import { ValidationError } from '../errors'
import { r2Config, r2Environment } from './r2-config'

const SET = {
  R2_ACCOUNT_ID: 'account',
  R2_ACCESS_KEY_ID: 'id',
  R2_SECRET_ACCESS_KEY: 'secret',
  R2_BUCKET: 'lemonify',
}

describe('r2Config', () => {
  it('works out the address from the account, unless one is set', () => {
    expect(r2Config(SET)).toEqual({
      endpoint: 'https://account.r2.cloudflarestorage.com',
      bucket: 'lemonify',
      accessKeyId: 'id',
      secretAccessKey: 'secret',
    })
    const endpoint = 'https://account.eu.r2.cloudflarestorage.com'
    expect(r2Config({ ...SET, R2_ENDPOINT: endpoint }).endpoint).toBe(endpoint)
  })

  it.each([
    'R2_ACCOUNT_ID',
    'R2_ACCESS_KEY_ID',
    'R2_SECRET_ACCESS_KEY',
    'R2_BUCKET',
  ])('refuses to go on without %s, or with it blank, naming it', (name) => {
    expect(() => r2Config({ ...SET, [name]: undefined })).toThrow(
      ValidationError,
    )
    expect(() => r2Config({ ...SET, [name]: ' ' })).toThrow(
      new RegExp(`missing: ${name}\\.`),
    )
  })

  it('names everything that is missing, and nothing that is secret', () => {
    const half = () => r2Config({ R2_SECRET_ACCESS_KEY: 'hush' })
    expect(half).toThrow(/missing: R2_ACCOUNT_ID, R2_ACCESS_KEY_ID, R2_BUCKET/)
    expect(half).not.toThrow(/hush/)
  })

  it('needs no account when the address is set', () => {
    const { R2_ACCOUNT_ID: _account, ...rest } = SET
    const endpoint = 'http://127.0.0.1:9000'
    expect(r2Config({ ...rest, R2_ENDPOINT: endpoint }).endpoint).toBe(endpoint)
  })

  it('refuses an address that is not one', () => {
    expect(() => r2Config({ ...SET, R2_ENDPOINT: 'nowhere' })).toThrow(
      /R2_ENDPOINT: it must be a web address/,
    )
  })
})

describe('r2Environment', () => {
  it('points another process at the same bucket', () => {
    const config = r2Config(SET)
    expect(r2Config(r2Environment(config))).toEqual(config)
  })
})
