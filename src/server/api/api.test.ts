// @vitest-environment node
import { readFileSync } from 'node:fs'
import path from 'node:path'

import { MutationObserver, QueryClient } from '@tanstack/react-query'
import { afterAll, beforeEach, describe, expect, it } from 'vitest'

import { createApiClient, createApiQueries } from '@/features/api/api-client'
import { breakingChanges } from '@/features/api/breaking-changes'
import { apiContract } from '@/features/api/contract'
import type { ErrorCode } from '@/features/api/error-codes'
import type { KeybindingsFile } from '@/features/keybindings/keybindings-file'

import { RATE_LIMITS } from '../limits/rate-limits.ts'
import { API_URL, ApiHarness } from '../testing/api-harness.ts'
import { describeApi } from './openapi-document.ts'

const BASE_URL = API_URL
const KEYBINDINGS_URL = `${BASE_URL}/keybindings`
const NOTHING_CHANGED: KeybindingsFile = { version: 1, bindings: {} }

/** The test that has every endpoint of each part of the API answer all it promises. */
const TRIED_IN: Record<keyof typeof apiContract, string> = {
  activity: 'activity-api',
  aiLayerTools: 'pictures-and-tools-api',
  aiModels: 'server-facts-api',
  agents: 'agents-api',
  aiSteps: 'pictures-and-tools-api',
  aiTools: 'server-facts-api',
  apiDocument: 'server-facts-api',
  apiKeys: 'api-keys-api',
  auth: 'account-api',
  credits: 'server-facts-api',
  documents: 'documents-api',
  drawing: 'documents-api',
  exportFormats: 'server-facts-api',
  images: 'images-api',
  jobs: 'jobs-api',
  keybindings: 'api',
  layerTools: 'pictures-and-tools-api',
  luts: 'luts-api',
  portraitFocus: 'pictures-and-tools-api',
  previewCopies: 'pictures-and-tools-api',
  realtime: 'server-facts-api',
  renders: 'pictures-and-tools-api',
  results: 'results-api',
  runs: 'workflows-api',
  textScript: 'text-script-api',
  users: 'account-api',
  webhooks: 'webhooks-api',
  workflowRenders: 'pictures-and-tools-api',
  workflows: 'workflows-api',
}

let harness: ApiHarness

/** What the tests had each endpoint answer, so nothing its document promises is left untried. */
const answered = new Set<string>()

afterAll(() => {
  expect(harness.api.untried(apiContract.keybindings)).toEqual([])
})

beforeEach(async () => {
  harness = await ApiHarness.start(answered)
})

function send(request: Request): Promise<Response> {
  return harness.handle(request)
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

/** A change to nothing but these actions, made on the shortcuts as first given. */
function change(
  bindings: Record<string, string[]>,
  revision: string | null = null,
): string {
  return JSON.stringify({ revision, overrides: { version: 1, bindings } })
}

async function expectFailure(
  response: Response,
  status: number,
  code: ErrorCode,
  message: string,
  field?: string,
): Promise<void> {
  expect(response.status).toBe(status)
  expect(await response.json()).toEqual({
    data: [],
    error: message,
    code,
    ...(field === undefined ? {} : { field }),
    requestId: response.headers.get('X-Request-Id'),
  })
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
    const saved = await put(change({ 'edit.redo': ['ALT+y'] }))
    expect(saved.status).toBe(200)
    expect(await (await get()).json()).toMatchObject({
      overrides: { bindings: { 'edit.redo': ['alt+y'] } },
      effective: { 'edit.redo': ['alt+y'] },
    })
    expect(harness.changes.eventsFor('ann')).toEqual([
      { type: 'keybindings.changed' },
    ])
  })

  it('keep each person to their own', async () => {
    await put(change({ 'edit.redo': ['alt+y'] }))
    harness.actor = { userId: 'bob', name: 'Bob' }
    expect(await (await get()).json()).toMatchObject({
      overrides: NOTHING_CHANGED,
    })
  })

  it('answer with what the service says is wrong', async () => {
    await expectFailure(
      await put(change({ 'edit.nope': ['a'] })),
      422,
      'unknown_action',
      'There is no action "edit.nope".',
      'overrides.bindings',
    )
    await expectFailure(
      await put(change({ 'edit.redo': ['mod+z'] })),
      409,
      'key_in_use',
      '"mod+z" would belong to Undo and Redo. Give it up from one of them first.',
      'overrides.bindings',
    )
    await expectFailure(
      await put(change({ 'view.fit': ['mod+w'] })),
      422,
      'invalid_input',
      expect.stringContaining('view.fit'),
      'overrides.bindings.view.fit.0',
    )
    for (const body of ['"nope"', '', '{"revision":null}', '{}']) {
      expect((await put(body)).status).toBe(422)
    }
  })
})

describe('two tabs changing the keyboard shortcuts', () => {
  it('keep the first change and refuse the second, made on what it replaced', async () => {
    const first = await (await put(change({ 'edit.redo': ['alt+y'] }))).json()
    await expectFailure(
      await put(change({ 'view.fit': ['alt+z'] })),
      409,
      'out_of_date',
      'Your keyboard shortcuts were changed somewhere else. Look at them again, then make your change.',
      'revision',
    )
    const next = await put(change({ 'view.fit': ['alt+z'] }, first.updatedAt))
    expect(next.status).toBe(200)
    expect(await next.json()).toMatchObject({
      overrides: { bindings: { 'view.fit': ['alt+z'] } },
    })
  })

  it('keep only one of two changes sent at once', async () => {
    const statuses = await Promise.all(
      ['edit.redo', 'view.fit'].map(
        async (id) => (await put(change({ [id]: ['alt+y'] }))).status,
      ),
    )
    expect(statuses.sort()).toEqual([200, 409])
  })
})

describe('every endpoint', () => {
  it('refuses someone who is not signed in', async () => {
    harness.actor = null
    await expectFailure(
      await get(),
      401,
      'sign_in_required',
      'Sign in to continue.',
    )
  })

  it('refuses a body that is not JSON', async () => {
    await expectFailure(
      await put('{'),
      400,
      'unreadable_request',
      'That request is not valid.',
    )
  })

  it('counts against the rate limit', async () => {
    for (let count = 0; count < RATE_LIMITS.default.burst; count += 1) {
      await get()
    }
    const refused = await get()
    expect(refused.status).toBe(429)
    expect(refused.headers.get('Retry-After')).toBe('1')
    expect(await refused.json()).toMatchObject({ code: 'rate_limited' })
  })

  it('answers an address there is nothing at with a 404', async () => {
    await expectFailure(
      await send(new Request(`${BASE_URL}/nope`)),
      404,
      'nothing_here',
      'There is nothing at this address.',
    )
  })

  it('answers a method an address does not take with a 405 naming those it does', async () => {
    const response = await send(
      new Request(KEYBINDINGS_URL, { method: 'DELETE' }),
    )
    expect(response.headers.get('Allow')).toBe('GET, PUT')
    await expectFailure(
      response,
      405,
      'method_not_allowed',
      'Use GET or PUT here.',
    )
  })

  it('gives each request an id of its own', async () => {
    const ids = new Set<string | null>()
    for (const response of [await get(), await get(), await put('{')]) {
      ids.add(response.headers.get('X-Request-Id'))
    }
    expect(ids.size).toBe(3)
  })

  it('hides what went wrong inside, and logs it', async () => {
    harness.keybindings.findByOwner = async () => {
      throw new Error('password=secret')
    }
    await expectFailure(
      await get(),
      500,
      'internal_error',
      'Something went wrong. Try again.',
    )
    expect(harness.logger.lines).toContainEqual(
      expect.objectContaining({ level: 'error', message: 'password=secret' }),
    )
  })
})

describe('the OpenAPI document', () => {
  const saved: unknown = JSON.parse(
    readFileSync('docs/api/openapi.v1.json', 'utf8'),
  )

  it('describes every request body', async () => {
    const document = await describeApi(apiContract)
    const body = document.paths?.['/keybindings']?.put?.requestBody
    expect(body).toMatchObject({
      content: {
        'application/json': {
          schema: {
            type: 'object',
            required: ['revision', 'overrides'],
            properties: {
              overrides: {
                properties: {
                  bindings: {
                    additionalProperties: { type: 'array', maxItems: 4 },
                  },
                },
              },
            },
          },
        },
      },
    })
    const withoutBody: Array<string | undefined> = []
    for (const path of Object.values(document.paths ?? {})) {
      for (const operation of [path?.post, path?.put, path?.patch]) {
        if (operation === undefined) continue
        const { operationId, requestBody } = operation
        if (requestBody === undefined) withoutBody.push(operationId)
        else expect(JSON.stringify(requestBody)).toContain('"schema"')
      }
    }
    expect(withoutBody.sort()).toEqual([
      'aiSteps.run',
      'jobs.cancel',
      'layerTools.transparencyMask',
      'runs.cancel',
      'webhooks.test',
      'webhooks.turnOn',
    ])
  })

  it('has every change to something name the revision it was made on, and be refused when that is out of date', async () => {
    const document = await describeApi(apiContract)
    for (const path of Object.values(document.paths ?? {})) {
      for (const operation of [path?.put, path?.patch]) {
        if (operation === undefined) continue
        const { operationId, requestBody, responses } = operation
        expect(JSON.stringify(requestBody), operationId).toMatch(
          /"required":\[[^\]]*"(revision|detailsRevision)"/,
        )
        expect(JSON.stringify(responses?.['409']), operationId).toContain(
          '"out_of_date"',
        )
      }
    }
  })

  it('lists the codes of each refusal, with what they mean', async () => {
    const document = await describeApi(apiContract)
    const refused = document.paths?.['/keybindings']?.put?.responses?.['409']
    expect(JSON.stringify(refused)).toContain(
      '"enum":["key_in_use","out_of_date"]',
    )
    expect(JSON.stringify(refused)).toContain('changed since the revision')
  })

  it('has the answers of every endpoint tried by a test', () => {
    for (const [part, name] of Object.entries(TRIED_IN)) {
      const test = readFileSync(path.join(__dirname, `${name}.test.ts`), 'utf8')
      const [, afterwards] = test.split('afterAll(')
      expect(afterwards, name).toContain(`apiContract.${part}`)
    }
  })

  it('breaks no app written for the saved one', async () => {
    expect(breakingChanges(saved, await describeApi(apiContract))).toEqual([])
  })

  it('is the saved one; run `pnpm api:document` after a change to the API', async () => {
    expect(await describeApi(apiContract)).toEqual(saved)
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
        onMutate: ({ overrides }) => {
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
    const overrides: KeybindingsFile = {
      version: 1,
      bindings: { 'view.fit': ['alt+z'] },
    }
    const saved = await save.mutate({ revision: before.updatedAt, overrides })
    expect(seen).toEqual([overrides])
    expect(cache.getQueryData(queryKey)?.effective['view.fit']).toEqual([
      'alt+z',
    ])
    await expect(
      save.mutate({
        revision: saved.updatedAt,
        overrides: { version: 1, bindings: { 'edit.nope': ['a'] } },
      }),
    ).rejects.toMatchObject({
      status: 422,
      code: 'unknown_action',
      data: { field: 'overrides.bindings', requestId: expect.any(String) },
      message: 'There is no action "edit.nope".',
    })
    expect(cache.getQueryData(queryKey)).toEqual(before)
  })
})
