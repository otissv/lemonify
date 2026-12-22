// @vitest-environment node
import { OpenAPIGenerator } from '@orpc/openapi'
import { ZodToJsonSchemaConverter } from '@orpc/zod/zod4'
import { MutationObserver, QueryClient } from '@tanstack/react-query'
import { beforeEach, describe, expect, it } from 'vitest'

import { createApiClient, createApiQueries } from '@/features/api/api-client'
import { apiContract } from '@/features/api/contract'
import type { KeybindingsFile } from '@/features/keybindings/keybindings-file'

import { MemoryKeybindingDao } from '../dao/memory/keybinding-dao.ts'
import type { Actor } from '../domain/actor.ts'
import { systemClock } from '../domain/clock.ts'
import { KeybindingHandler } from '../handlers/keybinding-handler.ts'
import { MemoryLogger } from '../http/logger.ts'
import { FixedWindowRateLimiter, RATE_LIMITS } from '../http/rate-limiter.ts'
import { KeybindingService } from '../services/keybinding-service.ts'
import { RecordingPublisher } from '../testing/fakes.ts'
import { createApi } from './api.ts'
import type { Api } from './api.ts'

const BASE_URL = 'http://localhost/api/v1'
const KEYBINDINGS_URL = `${BASE_URL}/keybindings`
const ADDRESS = '127.0.0.1'
const NOTHING_CHANGED: KeybindingsFile = { version: 1, bindings: {} }

let actor: Actor | null
let api: Api
let logger: MemoryLogger
let changes: RecordingPublisher
let dao: MemoryKeybindingDao

beforeEach(() => {
  actor = { userId: 'ann', name: 'Ann' }
  logger = new MemoryLogger()
  changes = new RecordingPublisher()
  dao = new MemoryKeybindingDao()
  const keybindings = new KeybindingService({
    keybindings: dao,
    clock: systemClock,
    changes,
  })
  api = createApi({
    guard: {
      auth: { getActor: async () => actor },
      logger,
      rateLimiter: new FixedWindowRateLimiter(),
    },
    handlers: { keybindings: new KeybindingHandler(keybindings) },
  })
})

function send(request: Request): Promise<Response> {
  return api.handle(request, ADDRESS)
}

function get(): Promise<Response> {
  return send(new Request(KEYBINDINGS_URL))
}

function put(body: string): Promise<Response> {
  return send(
    new Request(KEYBINDINGS_URL, {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body,
    }),
  )
}

function file(bindings: Record<string, string[]>): string {
  return JSON.stringify({ version: 1, bindings })
}

async function expectFailure(
  response: Response,
  status: number,
  message: string,
): Promise<void> {
  expect(response.status).toBe(status)
  expect(await response.json()).toEqual({ data: [], error: message })
}

describe('the keyboard shortcuts endpoints', () => {
  it('give a person who changed nothing the defaults', async () => {
    const response = await get()
    expect(response.status).toBe(200)
    expect(await response.json()).toMatchObject({
      overrides: NOTHING_CHANGED,
      effective: { 'edit.undo': ['mod+z'] },
      updatedAt: null,
    })
  })

  it('save a change, give it back and tell the open tabs', async () => {
    const saved = await put(file({ 'edit.redo': ['ALT+y'] }))
    expect(saved.status).toBe(200)
    expect(await (await get()).json()).toMatchObject({
      overrides: { bindings: { 'edit.redo': ['alt+y'] } },
      effective: { 'edit.redo': ['alt+y'] },
    })
    expect(changes.eventsFor('ann')).toEqual([{ type: 'keybindings.changed' }])
  })

  it('keep each person to their own', async () => {
    await put(file({ 'edit.redo': ['alt+y'] }))
    actor = { userId: 'bob', name: 'Bob' }
    expect(await (await get()).json()).toMatchObject({
      overrides: NOTHING_CHANGED,
    })
  })

  it('answer with what the service says is wrong', async () => {
    await expectFailure(
      await put(file({ 'edit.nope': ['a'] })),
      422,
      'There is no action "edit.nope".',
    )
    await expectFailure(
      await put(file({ 'edit.redo': ['mod+z'] })),
      409,
      '"mod+z" would belong to Undo and Redo. Give it up from one of them first.',
    )
    expect((await put('"nope"')).status).toBe(422)
    expect((await put('')).status).toBe(422)
  })
})

describe('every endpoint', () => {
  it('refuses someone who is not signed in', async () => {
    actor = null
    await expectFailure(await get(), 401, 'Sign in to continue.')
  })

  it('refuses a body that is not JSON', async () => {
    await expectFailure(await put('{'), 400, 'That request is not valid.')
  })

  it('counts against the rate limit', async () => {
    for (let count = 0; count < RATE_LIMITS.default.limit; count += 1) {
      await get()
    }
    expect((await get()).status).toBe(429)
  })

  it('answers an address there is nothing at with a 404', async () => {
    await expectFailure(
      await send(new Request(`${BASE_URL}/nope`)),
      404,
      'There is nothing at this address.',
    )
  })

  it('hides what went wrong inside, and logs it', async () => {
    dao.findByOwner = async () => {
      throw new Error('password=secret')
    }
    await expectFailure(await get(), 500, 'Something went wrong. Try again.')
    expect(logger.lines).toContainEqual(
      expect.objectContaining({ level: 'error', message: 'password=secret' }),
    )
  })
})

describe('the OpenAPI document', () => {
  it('describes every request body', async () => {
    const generator = new OpenAPIGenerator({
      schemaConverters: [new ZodToJsonSchemaConverter()],
    })
    const document = await generator.generate(apiContract, {
      info: { title: 'Lemonify', version: '1' },
    })
    const body = document.paths?.['/keybindings']?.put?.requestBody
    expect(body).toMatchObject({
      content: {
        'application/json': {
          schema: {
            type: 'object',
            required: ['version', 'bindings'],
            properties: {
              bindings: {
                additionalProperties: { type: 'array', maxItems: 4 },
              },
            },
          },
        },
      },
    })
    for (const path of Object.values(document.paths ?? {})) {
      for (const operation of [path?.post, path?.put, path?.patch]) {
        if (operation === undefined) continue
        expect(JSON.stringify(operation.requestBody)).toContain('"schema"')
      }
    }
  })
})

describe('the typed client with TanStack Query', () => {
  it('shows a change at once, settles it from the reply, and puts it back when refused', async () => {
    const client = createApiClient({ url: BASE_URL, fetch: send })
    const queries = createApiQueries(client)
    const cache = new QueryClient()
    const { queryKey, ...query } = queries.keybindings.get.queryOptions()
    const before = await cache.fetchQuery({ queryKey, ...query })
    const seen: unknown[] = []
    const save = new MutationObserver(
      cache,
      queries.keybindings.save.mutationOptions({
        onMutate: (overrides) => {
          cache.setQueryData(queryKey, { ...before, overrides })
          seen.push(cache.getQueryData(queryKey)?.overrides)
        },
        onSuccess: (view) => {
          cache.setQueryData(queryKey, view)
        },
        onError: () => {
          cache.setQueryData(queryKey, before)
        },
      }),
    )
    const change = { version: 1 as const, bindings: { 'view.fit': ['alt+z'] } }
    await save.mutate(change)
    expect(seen).toEqual([change])
    expect(cache.getQueryData(queryKey)?.effective['view.fit']).toEqual([
      'alt+z',
    ])
    await expect(
      save.mutate({ version: 1, bindings: { 'edit.nope': ['a'] } }),
    ).rejects.toMatchObject({
      status: 422,
      message: 'There is no action "edit.nope".',
    })
    expect(cache.getQueryData(queryKey)).toEqual(before)
  })
})
