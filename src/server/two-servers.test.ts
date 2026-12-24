// @vitest-environment node
import { randomUUID } from 'node:crypto'
import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import path from 'node:path'

import sharp from 'sharp'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import WebSocket from 'ws'

import { createSharpStep } from '@/features/pipeline/pipeline'
import { decodeEvent } from '@/features/realtime/realtime-events'
import type { RealtimeEvent } from '@/features/realtime/realtime-events'

import type { AuthGateway } from './auth/auth-gateway.ts'
import { AppRole, createApp } from './composition.ts'
import type { App } from './composition.ts'
import { databaseEnvironment, loadConfig } from './config/config.ts'
import { readEnvironment } from './config/environment.ts'
import { ConflictError } from './errors.ts'
import { MemoryLogger } from './http/logger.ts'
import { rateLimitRules } from './limits/rate-limits.ts'
import { ValkeyRateLimiter } from './limits/valkey-rate-limiter.ts'
import { ValkeyConnectionCounts } from './realtime/connection-counts.ts'
import { OtherServers } from './realtime/other-servers.ts'
import { startRealtimeServer } from './realtime/realtime-server.ts'
import { r2Environment } from './storage/r2-config.ts'
import { FakeImageEngine, FakeWorkerProcess } from './testing/fakes.ts'
import { startStandInS3 } from './testing/stand-in-s3.ts'
import type { StandInS3 } from './testing/stand-in-s3.ts'
import { createTestDatabase, insertTestUser } from './testing/test-database.ts'
import { loadValkeyConfig } from './valkey/valkey-config.ts'
import { Valkey } from './valkey/valkey.ts'

const ANN = { userId: 'ann', name: 'Ann' }
const ORIGIN = 'http://localhost:4000'

const AUTH: AuthGateway = {
  getActor: async () => ANN,
  signUp: async () => {
    throw new Error('Sign-up is not available in this test.')
  },
  handle: async () => new Response(null, { status: 404 }),
  withAgent: async () => new Response(null, { status: 401 }),
  findAgent: async () => null,
  close: async () => {},
}

type Server = { app: App; limiter: ValkeyRateLimiter; port: number }

const closers: Array<() => Promise<void> | void> = []
let root: string
let s3: StandInS3
let environment: Record<string, string>
let prefix: string

beforeEach(async () => {
  root = await mkdtemp(path.join(tmpdir(), 'lemonify-two-'))
  s3 = await startStandInS3()
  const test = await createTestDatabase()
  await insertTestUser(test.database, ANN.userId, ANN.name)
  environment = databaseEnvironment(test.config)
  prefix = `test-${randomUUID()}`
  closers.push(
    () => rm(root, { recursive: true, force: true }),
    () => s3.close(),
    () => test.close(),
  )
})

afterEach(async () => {
  for (const close of closers.splice(0).reverse()) await close()
})

/** A web server with a disk of its own, on the database, Valkey and R2 the other uses. */
async function startServer(name: string): Promise<Server> {
  const logger = new MemoryLogger()
  const config = loadConfig(
    {
      ...environment,
      ...r2Environment(s3.config),
      LEMONIFY_DATA_DIR: path.join(root, name),
    },
    2,
  )
  const valkey = await Valkey.connect(
    { ...loadValkeyConfig(readEnvironment()), prefix },
    logger,
  )
  const otherServers = new OtherServers(valkey, logger)
  const app = await createApp(config, {
    role: AppRole.WebServer,
    auth: AUTH,
    logger,
    otherServers,
    imageEngine: new FakeImageEngine(),
    startWorker: (pool) => new FakeWorkerProcess(pool, true),
  })
  const listening = vi.fn()
  await otherServers.listen({
    onChange: (userId, event) => app.realtime.publish(userId, event),
    onMissed: listening,
  })
  await vi.waitFor(() => expect(listening).toHaveBeenCalled())
  const limiter = new ValkeyRateLimiter(valkey, rateLimitRules())
  const realtime = await startRealtimeServer({
    hub: app.realtime,
    auth: AUTH,
    logger,
    limiter,
    counts: new ValkeyConnectionCounts(valkey, { perUser: 2, lastsMs: 60_000 }),
    trustedOrigins: [ORIGIN],
    host: '127.0.0.1',
    port: 0,
  })
  closers.push(
    () => valkey.close(),
    () => app.close(),
    () => realtime.close(),
  )
  return { app, limiter, port: realtime.port }
}

/** Opens a tab on a server; its answer is the events it hears, or the status it was refused with. */
function openTab({ port }: Server): Promise<RealtimeEvent[] | number> {
  const heard: RealtimeEvent[] = []
  const socket = new WebSocket(`ws://127.0.0.1:${port}/realtime`, {
    headers: { Origin: ORIGIN, Cookie: 'session=ann' },
  })
  socket.on('message', (data) => {
    const event = decodeEvent(data.toString())
    if (event !== undefined) heard.push(event)
  })
  return new Promise((resolve, reject) => {
    socket.once('open', () => resolve(heard))
    socket.once('unexpected-response', (_request, response) => {
      response.resume()
      resolve(response.statusCode ?? 0)
    })
    socket.once('error', reject)
  })
}

async function upload({ app }: Server): Promise<string> {
  const png = await sharp({
    create: { width: 8, height: 6, channels: 3, background: '#336699' },
  })
    .png()
    .toBuffer()
  const source = await app.sources.upload(
    ANN,
    (async function* () {
      yield png
    })(),
    'cat.png',
  )
  return source.id
}

describe('two web servers on one database, Valkey and R2', () => {
  let one: Server
  let two: Server

  beforeEach(async () => {
    one = await startServer('one')
    two = await startServer('two')
  })

  it('tell the tabs on both what changed on either', async () => {
    const tabs = [await openTab(one), await openTab(two)]
    await two.app.documents.create(ANN, await upload(one), 'Poster')
    for (const heard of tabs) {
      await vi.waitFor(() =>
        expect(heard).toContainEqual({ type: 'documents.changed' }),
      )
    }
  })

  it('count a person’s tabs together', async () => {
    await openTab(one)
    await openTab(two)
    expect(await openTab(one)).toBe(503)
  })

  it('count a person’s requests together', async () => {
    const { burst } = rateLimitRules().ai
    const charge = [{ kind: 'ai', cost: burst }] as const
    expect((await one.limiter.take('user:ann', charge)).allowed).toBe(true)
    expect((await two.limiter.take('user:ann', charge)).allowed).toBe(false)
  })

  it('save one of two edits made at once, and refuse the other', async () => {
    const { id, revision } = await one.app.documents.create(
      ANN,
      await upload(one),
    )
    const edits = await Promise.allSettled(
      [one, two].map(({ app }) =>
        app.documents.change(ANN, id, revision, {
          type: 'add-step',
          step: createSharpStep('blur'),
          index: 1,
        }),
      ),
    )
    const refused = edits.filter((edit) => edit.status === 'rejected')
    expect(refused).toHaveLength(1)
    expect(refused[0]?.reason).toBeInstanceOf(ConflictError)
    const [seenByOne, seenByTwo] = [
      await one.app.documents.get(ANN, id),
      await two.app.documents.get(ANN, id),
    ]
    expect(seenByOne).toEqual(seenByTwo)
    expect(seenByOne.revision).toBe(revision + 1)
  })

  it('open an image uploaded to the other', async () => {
    const id = await upload(one)
    const { stream, bytes } = await two.app.sources.open(ANN, id)
    let read = 0
    for await (const chunk of stream) read += Buffer.from(chunk).byteLength
    expect(read).toBe(bytes)
  })
})
