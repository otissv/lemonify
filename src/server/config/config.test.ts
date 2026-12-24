import path from 'node:path'

import { describe, expect, it } from 'vitest'

import { ValidationError } from '../errors'
import { DEFAULT_SITE_PORT, sitePort } from './site-port'
import {
  channelSocketPath,
  defaultCpuWorkers,
  loadConfig,
  loadDatabaseConfig,
  renderCacheDir,
  resultsDir,
  sourcesDir,
} from './config'

const R2 = {
  R2_ACCOUNT_ID: 'account',
  R2_ACCESS_KEY_ID: 'id',
  R2_SECRET_ACCESS_KEY: 'secret',
  R2_BUCKET: 'lemonify',
}

const POSTGRES = {
  POSTGRES_HOST: '127.0.0.1',
  POSTGRES_PORT: '5433',
  POSTGRES_USER: 'lemon',
  POSTGRES_PASSWORD: 'secret',
  POSTGRES_DATABASE: 'lemonify',
  POSTGRES_SCHEMA: 'public',
}

const SETTINGS = { ...POSTGRES, ...R2 }

describe('loadConfig', () => {
  it('uses the defaults from the plan', () => {
    const config = loadConfig({ ...SETTINGS }, 8, '/work')
    expect(config).toMatchObject({
      dataDir: '/work/.data',
      cpuWorkers: 4,
      gpuWorkers: 1,
      groupSharePercent: 50,
      maxWaitingJobsPerUser: 200,
      maxUploadBytes: 100 * 1024 * 1024,
      maxBundleBytes: 1024 * 1024 * 1024,
      aiBatchSize: 8,
      jobRetentionDays: 30,
      maxResultBytesPerUser: 20 * 1024 * 1024 * 1024,
      maxStrokeBytesPerUser: 1024 * 1024 * 1024,
      renderCacheBytes: 2 * 1024 * 1024 * 1024,
      rateLimitMultiplier: 1,
      baseUrl: 'http://localhost:4000',
      trustedOrigins: ['http://localhost:4000'],
      realtime: {
        host: '127.0.0.1',
        port: 4001,
        url: 'ws://localhost:4001/realtime',
      },
    })
    expect(config.authSecret).toBeUndefined()
  })

  describe("the website's port", () => {
    it('is the port the site and its live-updates server are put on, when none of the addresses are set', () => {
      const config = loadConfig({ ...SETTINGS, PORT: '6000' }, 8, '/work')
      expect(config.baseUrl).toBe('http://localhost:6000')
      expect(config.trustedOrigins).toEqual(['http://localhost:6000'])
      expect(config.realtime).toMatchObject({
        port: 6001,
        url: 'ws://localhost:6001/realtime',
      })
    })

    it('does not decide an address that is set: the base URL, and the live-updates port and address', () => {
      const config = loadConfig(
        {
          ...SETTINGS,
          PORT: '6000',
          LEMONIFY_BASE_URL: 'https://lemon.example.com',
          LEMONIFY_REALTIME_PORT: '9000',
          LEMONIFY_REALTIME_URL: 'wss://lemon.example.com/realtime',
        },
        8,
        '/work',
      )
      expect(config.baseUrl).toBe('https://lemon.example.com')
      expect(config.realtime).toMatchObject({
        port: 9000,
        url: 'wss://lemon.example.com/realtime',
      })
    })

    it('is 4000 when it is not set, and treats a blank value as not set', () => {
      expect(loadConfig({ ...SETTINGS }, 8, '/work').baseUrl).toBe(
        'http://localhost:4000',
      )
      expect(loadConfig({ ...SETTINGS, PORT: '' }, 8, '/work').baseUrl).toBe(
        'http://localhost:4000',
      )
    })

    it('refuses a value that is not a port, naming the variable', () => {
      for (const port of ['0', '70000', 'abc']) {
        expect(() =>
          loadConfig({ ...SETTINGS, PORT: port }, 8, '/work'),
        ).toThrow(/PORT/)
      }
    })

    it('is the same port the dev server listens on', () => {
      expect(sitePort({ PORT: '6000' })).toBe(6000)
      expect(sitePort({})).toBe(DEFAULT_SITE_PORT)
    })
  })

  it('reads how much to loosen the request limits', () => {
    expect(
      loadConfig(
        { ...SETTINGS, LEMONIFY_RATE_LIMIT_MULTIPLIER: '20' },
        8,
        '/work',
      ).rateLimitMultiplier,
    ).toBe(20)
    expect(() =>
      loadConfig(
        { ...SETTINGS, LEMONIFY_RATE_LIMIT_MULTIPLIER: '0' },
        8,
        '/work',
      ),
    ).toThrow(ValidationError)
  })

  describe('email', () => {
    it('sends none unless Resend is set up', () => {
      expect(loadConfig({ ...SETTINGS }, 8, '/work').email).toBeNull()
      expect(
        loadConfig(
          {
            ...SETTINGS,
            LEMONIFY_RESEND_API_KEY: ' ',
            LEMONIFY_EMAIL_FROM: '',
          },
          8,
          '/work',
        ).email,
      ).toBeNull()
    })

    it('reads the key and the sender', () => {
      expect(
        loadConfig(
          {
            ...SETTINGS,
            LEMONIFY_RESEND_API_KEY: 're_key',
            LEMONIFY_EMAIL_FROM: 'Lemonify <hello@example.com>',
          },
          8,
          '/work',
        ).email,
      ).toEqual({ apiKey: 're_key', from: 'Lemonify <hello@example.com>' })
    })

    it('needs the key and the sender together', () => {
      expect(() =>
        loadConfig(
          { ...SETTINGS, LEMONIFY_RESEND_API_KEY: 're_key' },
          8,
          '/work',
        ),
      ).toThrow(/go together/)
      expect(() =>
        loadConfig(
          { ...SETTINGS, LEMONIFY_EMAIL_FROM: 'hello@example.com' },
          8,
          '/work',
        ),
      ).toThrow(/go together/)
    })
  })

  describe('watching the server', () => {
    const load = (settings: Record<string, string> = {}) =>
      loadConfig({ ...SETTINGS, ...settings }, 8, '/work')

    it('has limits to alert at, shows no metrics and keeps activity for a year unless told otherwise', () => {
      expect(load()).toMatchObject({
        metricsToken: null,
        activityRetentionDays: 365,
        alerts: {
          email: null,
          errorPercent: 5,
          slowMs: 2000,
          slowPercent: 10,
          waitingMinutes: 10,
          failedJobPercent: 20,
        },
      })
      expect(load({ LEMONIFY_METRICS_TOKEN: '' }).metricsToken).toBeNull()
    })

    it('reads each setting', () => {
      const token = 't'.repeat(32)
      const config = load({
        LEMONIFY_METRICS_TOKEN: token,
        LEMONIFY_ACTIVITY_RETENTION_DAYS: '90',
        LEMONIFY_ALERT_EMAIL: 'ops@example.com',
        LEMONIFY_RESEND_API_KEY: 're_key',
        LEMONIFY_EMAIL_FROM: 'hello@example.com',
        LEMONIFY_ALERT_ERROR_PERCENT: '1',
        LEMONIFY_ALERT_SLOW_MS: '500',
        LEMONIFY_ALERT_SLOW_PERCENT: '2',
        LEMONIFY_ALERT_WAITING_MINUTES: '3',
        LEMONIFY_ALERT_FAILED_JOB_PERCENT: '4',
      })
      expect(config).toMatchObject({
        metricsToken: token,
        activityRetentionDays: 90,
        alerts: {
          email: 'ops@example.com',
          errorPercent: 1,
          slowMs: 500,
          slowPercent: 2,
          waitingMinutes: 3,
          failedJobPercent: 4,
        },
      })
    })

    it.each([
      ['a token that can be guessed', { LEMONIFY_METRICS_TOKEN: 'short' }],
      ['an address that is not one', { LEMONIFY_ALERT_EMAIL: 'ops' }],
      ['more than all of them', { LEMONIFY_ALERT_ERROR_PERCENT: '101' }],
      ['alerts by email with no Resend', { LEMONIFY_ALERT_EMAIL: 'a@b.co' }],
    ])('refuses %s, naming the setting', (_what, settings) => {
      expect(() => load(settings)).toThrow(Object.keys(settings)[0])
    })
  })

  describe('realtime', () => {
    it('listens on its own port and says where tabs reach it, from the site address', () => {
      expect(
        loadConfig(
          {
            ...SETTINGS,
            LEMONIFY_BASE_URL: 'http://localhost:3200',
            LEMONIFY_REALTIME_PORT: '3201',
          },
          8,
          '/work',
        ).realtime,
      ).toEqual({
        host: '127.0.0.1',
        port: 3201,
        url: 'ws://localhost:3201/realtime',
      })
    })

    it('uses a secure address when the site is served securely', () => {
      expect(
        loadConfig(
          { ...SETTINGS, LEMONIFY_BASE_URL: 'https://lemon.example.com' },
          8,
          '/work',
        ).realtime.url,
      ).toBe('wss://lemon.example.com:4001/realtime')
    })

    it('takes the address tabs reach it at, as when a proxy serves it on the site’s own port', () => {
      expect(
        loadConfig(
          {
            ...SETTINGS,
            LEMONIFY_BASE_URL: 'https://lemon.example.com',
            LEMONIFY_REALTIME_URL: 'wss://lemon.example.com/realtime',
            LEMONIFY_REALTIME_HOST: '0.0.0.0',
          },
          8,
          '/work',
        ).realtime,
      ).toEqual({
        host: '0.0.0.0',
        port: 4001,
        url: 'wss://lemon.example.com/realtime',
      })
    })

    it('refuses an address that is not a websocket one', () => {
      expect(() =>
        loadConfig(
          {
            ...SETTINGS,
            LEMONIFY_REALTIME_URL: 'http://localhost:3101/realtime',
          },
          8,
          '/work',
        ),
      ).toThrow(/LEMONIFY_REALTIME_URL/)
    })

    it('refuses an unencrypted address for a site served securely', () => {
      expect(() =>
        loadConfig(
          {
            ...SETTINGS,
            LEMONIFY_BASE_URL: 'https://lemon.example.com',
            LEMONIFY_REALTIME_URL: 'ws://lemon.example.com/realtime',
          },
          8,
          '/work',
        ),
      ).toThrow(/wss/)
    })

    it('refuses the site’s own port, which the website already listens on', () => {
      expect(() =>
        loadConfig({ ...SETTINGS, LEMONIFY_REALTIME_PORT: '4000' }, 8, '/work'),
      ).toThrow(/LEMONIFY_REALTIME_PORT/)
      expect(() =>
        loadConfig(
          { ...SETTINGS, PORT: '6000', LEMONIFY_REALTIME_PORT: '6000' },
          8,
          '/work',
        ),
      ).toThrow(/LEMONIFY_REALTIME_PORT/)
      expect(() =>
        loadConfig(
          {
            ...SETTINGS,
            LEMONIFY_BASE_URL: 'http://localhost:6000',
            LEMONIFY_REALTIME_PORT: '6000',
          },
          8,
          '/work',
        ),
      ).toThrow(/LEMONIFY_REALTIME_PORT/)
    })

    it('refuses a port that is not one', () => {
      for (const port of ['0', '70000', 'abc']) {
        expect(() =>
          loadConfig({ ...SETTINGS, LEMONIFY_REALTIME_PORT: port }, 8, '/work'),
        ).toThrow(ValidationError)
      }
    })
  })

  it('sizes the CPU pool from the cores the web server does not keep, between 1 and 4', () => {
    expect(defaultCpuWorkers(0)).toBe(1)
    expect(defaultCpuWorkers(2)).toBe(1)
    expect(defaultCpuWorkers(6)).toBe(2)
    expect(defaultCpuWorkers(8)).toBe(4)
    expect(defaultCpuWorkers(64)).toBe(4)
  })

  it('reads values from the environment', () => {
    const config = loadConfig(
      {
        ...SETTINGS,
        LEMONIFY_DATA_DIR: 'store',
        LEMONIFY_CPU_WORKERS: '3',
        LEMONIFY_GPU_WORKERS: '2',
        LEMONIFY_GROUP_SHARE: '25',
        LEMONIFY_BASE_URL: 'https://lemonify.example/app',
        LEMONIFY_TRUSTED_ORIGINS: 'https://a.example, https://b.example/x',
        LEMONIFY_AUTH_SECRET: 's'.repeat(32),
      },
      8,
      '/work',
    )
    expect(config.dataDir).toBe('/work/store')
    expect(config.cpuWorkers).toBe(3)
    expect(config.gpuWorkers).toBe(2)
    expect(config.groupSharePercent).toBe(25)
    expect(config.trustedOrigins).toEqual([
      'https://lemonify.example',
      'https://a.example',
      'https://b.example',
    ])
    expect(config.authSecret).toHaveLength(32)
  })

  it('counts CPU and GPU workers as processes, and says so when a count is not one', () => {
    for (const [name, value] of [
      ['LEMONIFY_CPU_WORKERS', '0'],
      ['LEMONIFY_CPU_WORKERS', '65'],
      ['LEMONIFY_GPU_WORKERS', 'many'],
    ] as const) {
      expect(() => loadConfig({ ...SETTINGS, [name]: value })).toThrow(
        new RegExp(`${name}: .*worker processes the web server starts`),
      )
    }
  })

  it('rejects bad values with a message that names the variable', () => {
    expect(() =>
      loadConfig({ ...SETTINGS, LEMONIFY_GROUP_SHARE: '0' }),
    ).toThrow(ValidationError)
    expect(() =>
      loadConfig({ ...SETTINGS, LEMONIFY_GROUP_SHARE: '101' }),
    ).toThrow(/LEMONIFY_GROUP_SHARE/)
    expect(() =>
      loadConfig({ ...SETTINGS, LEMONIFY_CPU_WORKERS: 'many' }),
    ).toThrow(/LEMONIFY_CPU_WORKERS/)
    expect(() =>
      loadConfig({ ...SETTINGS, LEMONIFY_AUTH_SECRET: 'short' }),
    ).toThrow(/LEMONIFY_AUTH_SECRET/)
    expect(() =>
      loadConfig({ ...SETTINGS, LEMONIFY_BASE_URL: 'not a url' }),
    ).toThrow(/LEMONIFY_BASE_URL/)
    expect(() =>
      loadConfig({
        ...SETTINGS,
        LEMONIFY_BASE_URL: 'http://lemon.example.com',
      }),
    ).toThrow(/LEMONIFY_BASE_URL: .*https/)
    for (const own of ['http://localhost:4000', 'http://127.0.0.1:4000']) {
      expect(loadConfig({ ...SETTINGS, LEMONIFY_BASE_URL: own }).baseUrl).toBe(
        own,
      )
    }
  })

  describe('the database', () => {
    it('is the Postgres server the POSTGRES_ settings name, with a pool of 10 connections by default', () => {
      expect(loadConfig({ ...SETTINGS }, 8, '/work').database).toEqual({
        host: '127.0.0.1',
        port: 5433,
        user: 'lemon',
        password: 'secret',
        database: 'lemonify',
        schema: 'public',
        poolSize: 10,
      })
    })

    it('takes its pool size from LEMONIFY_DATABASE_POOL_SIZE', () => {
      const config = loadConfig(
        { ...SETTINGS, LEMONIFY_DATABASE_POOL_SIZE: '3' },
        8,
        '/work',
      )
      expect(config.database.poolSize).toBe(3)
    })

    it.each([
      'POSTGRES_HOST',
      'POSTGRES_PORT',
      'POSTGRES_USER',
      'POSTGRES_PASSWORD',
      'POSTGRES_DATABASE',
      'POSTGRES_SCHEMA',
    ])('refuses to start without %s, naming it', (name) => {
      const environment: Record<string, string> = { ...SETTINGS }
      delete environment[name]
      expect(() => loadConfig(environment, 8, '/work')).toThrow(
        new RegExp(name),
      )
    })

    it('refuses a port or pool size that is not a positive whole number', () => {
      expect(() =>
        loadConfig({ ...SETTINGS, POSTGRES_PORT: 'five' }, 8, '/work'),
      ).toThrow(/POSTGRES_PORT/)
      expect(() =>
        loadConfig(
          { ...SETTINGS, LEMONIFY_DATABASE_POOL_SIZE: '0' },
          8,
          '/work',
        ),
      ).toThrow(/LEMONIFY_DATABASE_POOL_SIZE/)
    })
  })

  describe('the channel socket', () => {
    it('is in a folder of its own in the data directory', () => {
      expect(channelSocketPath({ dataDir: '/data' })).toBe(
        path.join('/data', 'run', 'lemonify.sock'),
      )
    })

    it('refuses a data directory so deep that the socket path is too long for the system, naming the variable', () => {
      const deep = `/${'d'.repeat(120)}`
      expect(() =>
        loadConfig({ ...SETTINGS, LEMONIFY_DATA_DIR: deep }, 8, '/work'),
      ).toThrow(/LEMONIFY_DATA_DIR.*too long/)
    })
  })

  it('refuses to start without the bucket its files are kept in', () => {
    const { R2_BUCKET: _bucket, ...rest } = SETTINGS
    expect(() => loadConfig(rest, 8, '/work')).toThrow(/R2_BUCKET/)
    expect(loadConfig(SETTINGS, 8, '/work').r2.bucket).toBe('lemonify')
  })

  it('gives the database’s settings alone to a tool that needs nothing else', () => {
    expect(loadDatabaseConfig(POSTGRES)).toEqual(
      loadConfig(SETTINGS, 8, '/work').database,
    )
    expect(() => loadDatabaseConfig(R2)).toThrow(/POSTGRES_HOST/)
  })

  it('places this server’s copies under the data directory', () => {
    const config = { dataDir: '/data' }
    expect(sourcesDir(config)).toBe(path.join('/data', 'sources'))
    expect(resultsDir(config)).toBe(path.join('/data', 'results'))
    expect(renderCacheDir(config)).toBe(path.join('/data', 'render-cache'))
  })
})
