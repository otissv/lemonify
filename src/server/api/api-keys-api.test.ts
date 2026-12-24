// @vitest-environment node
import { afterAll, beforeEach, describe, expect, it } from 'vitest'

import { KeyAccess } from '@/features/api-keys/api-key'
import type { MadeApiKey } from '@/features/api-keys/api-key'
import { apiContract } from '@/features/api/contract'
import { IDEMPOTENCY_KEY_HEADER } from '@/features/api/endpoint'

import type { Actor } from '../domain/actor.ts'
import { MOST_KEYS } from '../services/api-key-service.ts'
import { ApiHarness } from '../testing/api-harness.ts'
import { describeApi } from './openapi-document.ts'

const ANN: Actor = { userId: 'ann', name: 'Ann' }
const BOB: Actor = { userId: 'bob', name: 'Bob' }

/** What a read only key may ask for with something other than a GET: each works something out and keeps nothing of it for the person. */
const READS_THAT_ARE_NO_GET = [
  'post /documents/{id}/embedded-layers',
  'post /documents/{id}/layers/{layerId}/bucket-strokes',
  'post /documents/{id}/layers/{layerId}/wand-areas',
  'post /documents/{id}/picture-tiles',
  'post /documents/{id}/previews',
  'post /documents/{id}/steps/{stepId}/click-selections/previews',
  'post /documents/{id}/steps/{stepId}/mask-views',
  'post /documents/{id}/thumbnails',
  'post /selection-outlines',
  'post /workflows/{id}/embedded-layers',
  'post /workflows/{id}/picture-tiles',
  'post /workflows/{id}/previews',
  'post /workflows/{id}/thumbnails',
]

const answered = new Set<string>()
let harness: ApiHarness

beforeEach(async () => {
  harness = await ApiHarness.start(answered)
  for (const { userId, name } of [ANN, BOB]) {
    harness.users.add({
      id: userId,
      name,
      email: `${userId}@example.com`,
      createdAt: '2026-01-01T00:00:00.000Z',
    })
  }
})

afterAll(() => {
  expect(harness.api.untried(apiContract.apiKeys)).toEqual([])
})

async function make(access: KeyAccess = KeyAccess.Full): Promise<MadeApiKey> {
  const response = await harness.send('POST', '/api-keys', {
    name: 'Script',
    access,
  })
  expect(response.status).toBe(201)
  return response.json()
}

function signedWith(token: string): Record<string, string> {
  return { Authorization: `Bearer ${token}` }
}

/** The code each endpoint refuses a key with, by the endpoint; one with an answer of another status is left out. */
async function refusalsFor(token: string): Promise<Map<string, unknown>> {
  const { paths } = await describeApi(apiContract)
  const refusals = new Map<string, unknown>()
  for (const [path, item] of Object.entries(paths ?? {})) {
    const address = path.replaceAll(/\{\w+\}/g, 'x')
    for (const method of Object.keys(item ?? {})) {
      const response = await harness.send(
        method.toUpperCase(),
        address,
        undefined,
        signedWith(token),
      )
      if (response.status !== 403) continue
      refusals.set(`${method} ${path}`, (await response.json()).code)
    }
  }
  return refusals
}

describe('a person’s API keys', () => {
  it('are made, listed without the key, and cancelled', async () => {
    const { token, ...key } = await make(KeyAccess.Read)
    expect(key).toMatchObject({
      name: 'Script',
      access: 'read',
      lastUsedAt: null,
    })
    const listed = await harness.send('GET', '/api-keys')
    expect(await listed.json()).toEqual([key])

    const cancelled = await harness.send('DELETE', `/api-keys/${key.id}`)
    expect(cancelled.status).toBe(204)
    expect(await (await harness.send('GET', '/api-keys')).json()).toEqual([])
    const refused = await harness.send(
      'GET',
      '/documents',
      undefined,
      signedWith(token),
    )
    expect(refused.status).toBe(401)
  })

  it('are given in an answer nothing on the way may keep', async () => {
    const response = await harness.send('POST', '/api-keys', {
      name: 'Script',
      access: 'read',
    })
    expect(response.headers.get('Cache-Control')).toBe('no-store')
  })

  it('are each person’s own', async () => {
    const { id } = await make()
    harness.actor = BOB
    expect(await (await harness.send('GET', '/api-keys')).json()).toEqual([])
    const response = await harness.send('DELETE', `/api-keys/${id}`)
    expect(response.status).toBe(404)
    expect(await response.json()).toMatchObject({ code: 'not_found' })
  })

  it('need a name and what they may do, and stop at the most one person may have', async () => {
    const unnamed = await harness.send('POST', '/api-keys', { access: 'read' })
    expect(unnamed.status).toBe(422)
    expect(await unnamed.json()).toMatchObject({
      code: 'invalid_input',
      field: 'name',
      error: 'Give the key a name.',
    })
    for (let count = 0; count < MOST_KEYS; count += 1) await make()
    const refused = await harness.send('POST', '/api-keys', {
      name: 'One more',
      access: 'read',
    })
    expect(refused.status).toBe(429)
    expect(await refused.json()).toMatchObject({ code: 'limit_reached' })
  })

  it('are made once for an Idempotency-Key, and the key is not given again', async () => {
    const send = () =>
      harness.send(
        'POST',
        '/api-keys',
        { name: 'Script', access: 'read' },
        { [IDEMPOTENCY_KEY_HEADER]: 'k1' },
      )
    expect((await send()).status).toBe(201)
    const again = await send()
    expect(again.status).toBe(409)
    expect(await again.json()).toMatchObject({ code: 'answer_not_kept' })
    expect(await harness.apiKeys.list(ANN)).toHaveLength(1)
  })
})

describe('a request with a key', () => {
  it('acts for the person who made it, whoever is signed in where it is sent', async () => {
    const { token } = await make()
    for (const actor of [null, BOB]) {
      harness.actor = actor
      const response = await harness.send(
        'GET',
        '/users/me',
        undefined,
        signedWith(token),
      )
      expect(await response.json()).toMatchObject({ id: 'ann' })
    }
  })

  it('is refused when the key is wrong, though someone is signed in', async () => {
    const response = await harness.send(
      'GET',
      '/users/me',
      undefined,
      signedWith('lemonify_nope'),
    )
    expect(response.status).toBe(401)
    expect(response.headers.get('WWW-Authenticate')).toBe('Bearer')
    expect(await response.json()).toMatchObject({ code: 'invalid_api_key' })
  })

  it('can change something with full access', async () => {
    const { token } = await make()
    const response = await harness.send(
      'POST',
      '/workflows',
      { name: 'From a script' },
      signedWith(token),
    )
    expect(response.status).toBe(201)
  })

  it('changes nothing with a read only key: every endpoint that is not for reading refuses it', async () => {
    const { token } = await make(KeyAccess.Read)
    const refusals = await refusalsFor(token)
    const { paths } = await describeApi(apiContract)
    const open: string[] = []
    for (const [path, item] of Object.entries(paths ?? {})) {
      for (const method of Object.keys(item ?? {})) {
        const name = `${method} ${path}`
        if (method !== 'get' && !refusals.has(name)) open.push(name)
      }
    }
    expect(open.sort()).toEqual(READS_THAT_ARE_NO_GET)
    expect(refusals.get('patch /documents/{id}')).toBe('read_only_key')
  })

  it('cannot see, make or cancel keys, whatever its access, and may do all else', async () => {
    const { token } = await make()
    expect(Object.fromEntries(await refusalsFor(token))).toEqual({
      'get /activity': 'person_only',
      'get /agents': 'person_only',
      'delete /agents/{id}': 'person_only',
      'get /api-keys': 'person_only',
      'post /api-keys': 'person_only',
      'delete /api-keys/{id}': 'person_only',
      'get /webhooks': 'person_only',
      'post /webhooks': 'person_only',
      'delete /webhooks/{id}': 'person_only',
      'post /webhooks/{id}/turn-on': 'person_only',
      'post /webhooks/{id}/test': 'person_only',
      'get /webhooks/{id}/deliveries': 'person_only',
    })
    expect(await harness.apiKeys.list(ANN)).toHaveLength(1)
  })

  it('never has the key in the log', async () => {
    const { token } = await make(KeyAccess.Read)
    await refusalsFor(token)
    expect(harness.logger.lines.length).toBeGreaterThan(0)
    expect(JSON.stringify(harness.logger.lines)).not.toContain(token)
  })
})

describe('the OpenAPI document', () => {
  it('says how each endpoint is signed in to', async () => {
    const { security, components, paths } = await describeApi(apiContract)
    expect(security).toEqual([{ apiKey: [] }, { session: [] }])
    expect(components?.securitySchemes).toMatchObject({
      apiKey: { type: 'http', scheme: 'bearer' },
      session: { type: 'apiKey', in: 'cookie', name: 'lemonify.session_token' },
    })
    expect(paths?.['/api-keys']?.post?.security).toEqual([{ session: [] }])
    expect(paths?.['/auth/options']?.get?.security).toEqual([])
    expect(paths?.['/documents']?.get?.security).toBeUndefined()
  })
})
