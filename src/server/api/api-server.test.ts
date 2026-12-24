// @vitest-environment node
import { implement } from '@orpc/server'
import { beforeEach, describe, expect, it } from 'vitest'
import { z } from 'zod'

import { describedInput } from '@/features/api/described'
import { IDEMPOTENCY_KEY_HEADER, endpoint } from '@/features/api/endpoint'
import { fileBodySchema } from '@/features/api/file-body'
import { TAB_HEADER } from '@/features/realtime/realtime-events'

import { MemoryIdempotencyDao } from '../dao/memory/idempotency-dao.ts'
import { systemClock } from '../domain/clock.ts'
import { NotFoundError } from '../errors.ts'
import { MemoryLogger } from '../http/logger.ts'
import { currentRequestId, currentTab } from '../http/request-scope.ts'
import { MemoryRateLimiter } from '../limits/memory-rate-limiter.ts'
import { RATE_LIMITS } from '../limits/rate-limits.ts'
import { RequestMetrics } from '../metrics/request-metrics.ts'
import { IdempotencyService } from '../services/idempotency-service.ts'
import { DescribedApi } from '../testing/described-api.ts'
import { apiMiddleware } from './api-base.ts'
import type { ApiContext } from './api-base.ts'
import { serveApi } from './api-server.ts'

const BASE_URL = 'http://localhost/api/v1'
const thing = z.object({ id: z.number(), name: z.string() })

const contract = {
  make: endpoint(
    {
      method: 'POST',
      path: '/things',
      summary: 'Makes one',
      successStatus: 201,
    },
    ['not_found'],
  )
    .input(describedInput(z.object({ name: z.string() })))
    .output(thing),
  upload: endpoint({
    method: 'POST',
    path: '/files',
    summary: 'Takes a file',
    kind: 'upload',
    inputStructure: 'detailed',
  })
    .input(
      z.object({
        headers: z.looseObject({ 'x-file-name': z.string() }),
        body: fileBodySchema,
      }),
    )
    .output(z.object({ name: z.string(), bytes: z.number() })),
}

let api: DescribedApi
let logger: MemoryLogger
let metrics: RequestMetrics
let made: string[]
let firstBytes: () => void
let requestIds: Array<string | undefined>
let tabs: Array<string | undefined>

beforeEach(async () => {
  logger = new MemoryLogger()
  metrics = new RequestMetrics()
  made = []
  requestIds = []
  tabs = []
  firstBytes = () => undefined
  const guard = {
    auth: { getActor: async () => ({ userId: 'ann', name: 'Ann' }) },
    keys: { holderOf: async () => null },
    logger,
    metrics,
    rateLimiter: new MemoryRateLimiter(() => 0),
  }
  const { identify, once } = apiMiddleware({
    guard,
    idempotency: new IdempotencyService({
      keys: new MemoryIdempotencyDao(),
      clock: systemClock,
    }),
  })
  const base = implement(contract)
    .$context<ApiContext>()
    .use(identify)
    .use(once)
  const router = base.router({
    make: base.make.handler(async ({ input: { name } }) => {
      requestIds.push(currentRequestId())
      tabs.push(currentTab())
      if (name === 'missing') throw new NotFoundError('No such name.')
      if (name === 'crash') throw new Error('disk full')
      made.push(name)
      return { id: made.length, name }
    }),
    upload: base.upload.handler(async ({ input: { headers, body } }) => {
      let bytes = 0
      const stream = body instanceof Blob ? body.stream() : body
      for await (const chunk of stream) {
        bytes += chunk.length
        firstBytes()
      }
      return { name: headers['x-file-name'], bytes }
    }),
  })
  api = await DescribedApi.of(contract, serveApi(contract, router, guard))
})

function make(name: string, key?: string): Promise<Response> {
  return api.handle(
    new Request(`${BASE_URL}/things`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        ...(key === undefined ? {} : { [IDEMPOTENCY_KEY_HEADER]: key }),
      },
      body: JSON.stringify({ name }),
    }),
    '127.0.0.1',
  )
}

async function codeOf(response: Response): Promise<unknown> {
  return (await response.json()).code
}

describe('the tab that asks', () => {
  it('is known while its request is done, and only when it is an id', async () => {
    const tab = '6f1c6c4e-0f43-4a8f-9a57-2d2f0f8f2b11'
    for (const value of [tab, 'not an id']) {
      await api.handle(
        new Request(`${BASE_URL}/things`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', [TAB_HEADER]: value },
          body: '{"name":"a"}',
        }),
        '127.0.0.1',
      )
    }
    await make('b')
    expect(tabs).toEqual([tab, undefined, undefined])
  })
})

describe('a request that makes something', () => {
  it('is done once for its Idempotency-Key, and answered the same again', async () => {
    const first = await make('a', 'k1')
    const again = await make('a', 'k1')
    expect([first.status, again.status]).toEqual([201, 201])
    expect(await again.json()).toEqual(await first.json())
    expect(made).toEqual(['a'])
  })

  it('is done each time without a key, or with another', async () => {
    await make('a')
    await make('a')
    await make('a', 'k1')
    await make('a', 'k2')
    expect(made).toHaveLength(4)
  })

  it('is refused when its key was used for something else', async () => {
    await make('a', 'k1')
    const response = await make('b', 'k1')
    expect(response.status).toBe(422)
    expect(await codeOf(response)).toBe('idempotency_key_reused')
    expect(made).toEqual(['a'])
  })

  it('may be sent again after a refusal, but not after an unexpected failure', async () => {
    expect((await make('missing', 'k1')).status).toBe(404)
    expect((await make('a', 'k1')).status).toBe(201)
    expect((await make('crash', 'k2')).status).toBe(500)
    const again = await make('crash', 'k2')
    expect(again.status).toBe(409)
    expect(await codeOf(again)).toBe('outcome_unknown')
  })

  it('refuses a key it cannot keep', async () => {
    const response = await make('a', 'x'.repeat(300))
    expect(response.status).toBe(400)
    expect(await codeOf(response)).toBe('invalid_idempotency_key')
  })

  it('knows its own request id, the one it is answered with', async () => {
    const response = await make('a')
    expect(requestIds).toEqual([response.headers.get('X-Request-Id')])
  })
})

describe('the rate limits', () => {
  function left(response: Response): string | null {
    return response.headers.get('RateLimit')
  }

  it('are counted by what the endpoint is, with the work it causes', async () => {
    expect(left(await make('a'))).toBe('"default";r=299;t=1, "work";r=1199;t=1')
    const upload = await api.handle(
      new Request(`${BASE_URL}/files`, {
        method: 'POST',
        headers: { 'Content-Type': 'image/png', 'X-File-Name': 'a.png' },
        body: new Uint8Array(1),
      }),
      '127.0.0.1',
    )
    expect(left(upload)).toBe('"upload";r=29;t=2, "work";r=1194;t=1')
  })

  it('count a request whose body cannot be read', async () => {
    const send = () =>
      api.handle(
        new Request(`${BASE_URL}/things`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: '{',
        }),
        '127.0.0.1',
      )
    for (let sent = 0; sent < RATE_LIMITS.default.burst; sent += 1) {
      expect((await send()).status).toBe(400)
    }
    const refused = await send()
    expect(refused.status).toBe(429)
    expect(refused.headers.get('Retry-After')).toBe('1')
    expect(await codeOf(refused)).toBe('rate_limited')
  })

  it('count a request to an address there is nothing at', async () => {
    const response = await api.handle(
      new Request(`${BASE_URL}/nope`),
      '127.0.0.1',
    )
    expect(response.status).toBe(404)
    expect(left(response)).toBe('"default";r=299;t=1')
  })
})

describe('the metrics', () => {
  it('count each request under its endpoint, whatever address was asked for', async () => {
    await make('a')
    await make('crash')
    for (const path of ['/nope', '/nothing/here']) {
      await api.handle(new Request(`${BASE_URL}${path}`), '127.0.0.1')
    }
    await api.handle(new Request(`${BASE_URL}/things`), '127.0.0.1')
    expect(metrics.lately(60_000)).toEqual([
      { name: 'POST /api/v1/things', requests: 2, errors: 1, slow: 0 },
      { name: 'GET /api/v1/*', requests: 2, errors: 0, slow: 0 },
      { name: 'GET /api/v1/things', requests: 1, errors: 0, slow: 0 },
    ])
  })
})

describe('an upload', () => {
  it('reaches the handler as it arrives: the first bytes before the last are sent', async () => {
    const arrived = new Promise<void>((resolve) => {
      firstBytes = resolve
    })
    let sent = 0
    const body = new ReadableStream<Uint8Array>({
      async pull(controller) {
        sent += 1
        if (sent === 1) {
          controller.enqueue(new Uint8Array(3))
          return
        }
        await arrived
        controller.enqueue(new Uint8Array(2))
        controller.close()
      },
    })
    const init: RequestInit & { duplex: 'half' } = {
      method: 'POST',
      headers: { 'Content-Type': 'image/png', 'X-File-Name': 'a.png' },
      body,
      duplex: 'half',
    }
    const response = await api.handle(
      new Request(`${BASE_URL}/files`, init),
      '127.0.0.1',
    )
    expect(await response.json()).toEqual({ name: 'a.png', bytes: 5 })
  }, 3000)
})

describe('the OpenAPI document', () => {
  it('says a request that makes something takes an Idempotency-Key', async () => {
    const { describeApi } = await import('./openapi-document.ts')
    const document = await describeApi(contract)
    expect(document.paths?.['/things']?.post?.parameters).toContainEqual(
      expect.objectContaining({ name: IDEMPOTENCY_KEY_HEADER, in: 'header' }),
    )
  })
})
