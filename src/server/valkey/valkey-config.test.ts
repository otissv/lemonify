import { describe, expect, it } from 'vitest'

import { loadValkeyConfig } from './valkey-config'

describe('loadValkeyConfig', () => {
  it('needs only a password; the rest is this machine', () => {
    expect(loadValkeyConfig({ VALKEY_PASSWORD: 'secret' })).toEqual({
      host: '127.0.0.1',
      port: 6379,
      password: 'secret',
      tls: false,
      prefix: 'lemonify',
    })
  })

  it('reads every setting', () => {
    expect(
      loadValkeyConfig({
        VALKEY_HOST: 'valkey.internal',
        VALKEY_PORT: '6380',
        VALKEY_PASSWORD: 'secret',
        VALKEY_TLS: 'true',
        VALKEY_PREFIX: 'staging',
      }),
    ).toEqual({
      host: 'valkey.internal',
      port: 6380,
      password: 'secret',
      tls: true,
      prefix: 'staging',
    })
  })

  it('names the setting that is missing or wrong', () => {
    expect(() => loadValkeyConfig({})).toThrow(/VALKEY_PASSWORD/)
    expect(() =>
      loadValkeyConfig({ VALKEY_PASSWORD: 's', VALKEY_PORT: '0' }),
    ).toThrow(/VALKEY_PORT/)
    expect(() =>
      loadValkeyConfig({ VALKEY_PASSWORD: 's', VALKEY_TLS: 'yes' }),
    ).toThrow(/VALKEY_TLS/)
  })
})
