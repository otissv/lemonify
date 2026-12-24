// @vitest-environment node
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

const startBackground = vi.fn(() => Promise.resolve())
const startRealtimeServer = vi.fn()
const startChannelServer = vi.fn()
const createApp = vi.fn()
const hub = { name: 'hub', publish: vi.fn(), closeAll: vi.fn() }
const changes = { publish: vi.fn() }
const valkeyListen = vi.fn()
const closeValkey = vi.fn()
const closeApp = vi.fn()
const closeRealtime = vi.fn()
const logError = vi.fn()
const isWorking = vi.fn(() => false)
const workers = { wake: vi.fn(), isWorking }
const queryDatabase = vi.fn(async () => ({ rows: [] }))

vi.mock('@tanstack/react-start/server-only', () => ({}))
vi.mock('../config/config.ts', () => ({
  loadConfig: () => ({}),
  channelSocketPath: () => '/data/run/lemonify.sock',
}))
vi.mock('../valkey/valkey-config.ts', () => ({ loadValkeyConfig: () => ({}) }))
vi.mock('../valkey/valkey.ts', () => ({
  Valkey: {
    connect: async () => ({
      key: vi.fn(),
      run: vi.fn(),
      publish: vi.fn(),
      listen: valkeyListen,
      close: closeValkey,
      isReachable: async () => true,
    }),
  },
}))
vi.mock('./logger.ts', () => ({
  consoleLogger: { info: vi.fn(), warn: vi.fn(), error: logError },
}))
vi.mock('../channel/channel-server.ts', () => ({ startChannelServer }))
vi.mock('../composition.ts', () => ({
  AppRole: { WebServer: 'web-server', Process: 'process' },
  createApp: (...args: unknown[]) => {
    const refused: unknown = createApp(...args)
    if (refused instanceof Error) return Promise.reject(refused)
    return Promise.resolve({
      auth: { name: 'auth' },
      questionKey: new Uint8Array(32),
      config: {
        baseUrl: 'http://localhost:3100',
        rateLimitMultiplier: 1,
        metricsToken: null,
        alerts: { slowMs: 2000, email: null },
        trustedOrigins: ['http://localhost:3100'],
        realtime: { host: '127.0.0.1', port: 3101 },
      },
      database: { raw: queryDatabase },
      realtime: hub,
      changes,
      workers,
      startBackground,
      close: closeApp,
    })
  },
}))
vi.mock('../realtime/realtime-server.ts', () => ({
  startRealtimeServer,
  DEFAULT_REALTIME_TIMING: { heartbeatMs: 30_000, sessionCheckMs: 60_000 },
}))

const KEY = Symbol.for('lemonify.web-runtime')

beforeEach(() => {
  startRealtimeServer.mockResolvedValue({ port: 3101, close: closeRealtime })
  startChannelServer.mockResolvedValue({ close: vi.fn() })
})

afterEach(() => {
  Reflect.deleteProperty(globalThis, KEY)
  startBackground.mockClear()
  startRealtimeServer.mockReset()
  startChannelServer.mockReset()
  createApp.mockReset()
  closeValkey.mockClear()
  closeApp.mockClear()
  closeRealtime.mockClear()
  logError.mockClear()
  hub.publish.mockClear()
  hub.closeAll.mockClear()
  changes.publish.mockClear()
  valkeyListen.mockReset()
  workers.wake.mockClear()
})

describe('getRuntime', () => {
  it('starts the background work (the worker pool and the cleanup) once', async () => {
    const { getRuntime } = await import('./runtime.ts')

    await getRuntime()
    await getRuntime()

    expect(startBackground).toHaveBeenCalledTimes(1)
  })

  it('says whether the database, Valkey and the workers can be used', async () => {
    const { getRuntime } = await import('./runtime.ts')
    const { health } = await getRuntime()

    expect(await health.database()).toBe(true)
    expect(await health.valkey()).toBe(true)
    expect(await health.workers()).toBe(false)
    isWorking.mockReturnValue(true)
    expect(await health.workers()).toBe(true)
    queryDatabase.mockRejectedValueOnce(new Error('The database is not up.'))
    await expect(health.database()).rejects.toThrow('The database is not up.')
  })

  it('starts the realtime server once, for the site’s own origins, on the configured address', async () => {
    const { getRuntime } = await import('./runtime.ts')

    await getRuntime()
    await getRuntime()

    expect(startRealtimeServer).toHaveBeenCalledTimes(1)
    expect(startRealtimeServer).toHaveBeenCalledWith(
      expect.objectContaining({
        hub,
        auth: { name: 'auth' },
        trustedOrigins: ['http://localhost:3100'],
        host: '127.0.0.1',
        port: 3101,
      }),
    )
  })

  it('composes the app as the web server, whose services tell its own tabs', async () => {
    const { getRuntime } = await import('./runtime.ts')

    await getRuntime()

    expect(createApp).toHaveBeenCalledWith(
      expect.anything(),
      expect.objectContaining({
        role: 'web-server',
        otherServers: expect.objectContaining({
          publish: expect.any(Function),
        }),
      }),
    )
  })

  it('listens once on the data folder’s socket and passes the other processes’ changes to the open tabs of every web server', async () => {
    const { getRuntime } = await import('./runtime.ts')

    await getRuntime()
    await getRuntime()

    expect(startChannelServer).toHaveBeenCalledTimes(1)
    const [deps] = startChannelServer.mock.calls[0] ?? []
    expect(deps).toMatchObject({ socketPath: '/data/run/lemonify.sock' })
    deps.onChange('ann', { type: 'results.changed' })
    expect(changes.publish).toHaveBeenCalledWith('ann', {
      type: 'results.changed',
    })
  })

  it('tells its own tabs what changed on another web server, and has them connect again when it may have missed some', async () => {
    const { getRuntime } = await import('./runtime.ts')

    await getRuntime()

    const [, onMessage, onListening] = valkeyListen.mock.calls[0] ?? []
    const event = { type: 'results.changed' }
    onMessage(JSON.stringify({ from: 'another', userId: 'ann', event }))
    expect(hub.publish).toHaveBeenCalledWith('ann', event)
    expect(changes.publish).not.toHaveBeenCalled()
    onListening()
    expect(hub.closeAll).toHaveBeenCalledWith(1013, expect.any(String))
  })

  it('wakes its workers when another process says it queued jobs for them', async () => {
    const { getRuntime } = await import('./runtime.ts')

    await getRuntime()

    const [deps] = startChannelServer.mock.calls[0] ?? []
    deps.onQueued(['gpu'])
    expect(workers.wake).toHaveBeenCalledWith(['gpu'])
  })

  it('stops with a message that names the variable when the port is taken', async () => {
    startRealtimeServer.mockRejectedValue(new Error('listen EADDRINUSE'))
    const { getRuntime } = await import('./runtime.ts')

    await expect(getRuntime()).rejects.toThrow(
      /127\.0\.0\.1:3101.*LEMONIFY_REALTIME_PORT.*EADDRINUSE/,
    )
  })

  it('logs why it could not start, once, however many requests waited for it', async () => {
    createApp.mockReturnValue(new Error('The bucket belongs to another.'))
    const { getRuntime } = await import('./runtime.ts')

    const outcomes = await Promise.allSettled([getRuntime(), getRuntime()])

    expect(outcomes.map(({ status }) => status)).toEqual([
      'rejected',
      'rejected',
    ])
    expect(logError).toHaveBeenCalledTimes(1)
    expect(logError).toHaveBeenCalledWith('The website could not start', {
      detail: 'The bucket belongs to another.',
    })
  })

  it('starts on a later request, once what stopped it is put right', async () => {
    createApp.mockReturnValueOnce(new Error('The database is not up.'))
    const { getRuntime } = await import('./runtime.ts')
    await expect(getRuntime()).rejects.toThrow('The database is not up.')

    await expect(getRuntime()).resolves.toBeDefined()

    expect(createApp).toHaveBeenCalledTimes(2)
  })

  it('closes what it had opened when it cannot start, last first', async () => {
    startChannelServer.mockRejectedValue(new Error('The folder is in use.'))
    const { getRuntime } = await import('./runtime.ts')

    await expect(getRuntime()).rejects.toThrow('The folder is in use.')

    const order = [closeRealtime, closeApp, closeValkey].map(
      (close) => close.mock.invocationCallOrder[0],
    )
    expect(order).not.toContain(undefined)
    expect([...order].sort((a, b) => Number(a) - Number(b))).toEqual(order)
  })

  it('still says why it could not start when closing fails too', async () => {
    createApp.mockReturnValueOnce(new Error('The database is not up.'))
    closeValkey.mockRejectedValueOnce(new Error('Already closed.'))
    const { getRuntime } = await import('./runtime.ts')

    await expect(getRuntime()).rejects.toThrow('The database is not up.')
  })
})
