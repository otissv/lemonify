import { readFileSync } from 'node:fs'

import { expect, request as playwrightRequest, test } from '@playwright/test'
import type { APIRequestContext, APIResponse } from '@playwright/test'
import sharp from 'sharp'
import { z } from 'zod'

import { E2E_ORIGIN } from '../playwright.config.ts'
import { CHROMIUM_NO_GPU_ARGS } from '../src/features/render-engine/testing/browser-launch.ts'
import { RunsResult, WorkflowResult, cliResult } from './cli.ts'
import { E2E_STORE } from './database.ts'
import { SCRATCH_ACCOUNTS } from './global-setup.ts'
import type { Manifest } from './seed.ts'
import { cubeFile } from './lut-files.ts'
import { uniqueName } from './workflow-page.ts'

/**
 * Every route under /api, called over HTTP as a browser or a script would:
 * what it gives its owner, and that it refuses someone who is not signed in,
 * another User, and requests it cannot take, always answering a failure as
 * { data: [], error } with no detail of the server's insides.
 */
const OWNER = SCRATCH_ACCOUNTS.api
const OTHER = SCRATCH_ACCOUNTS.apiOther
const DATA = E2E_STORE
const USER = ['--user', OWNER.user.name]
const RUN_TIMEOUT = 60_000
const UNKNOWN_ID = '00000000-0000-4000-8000-000000000000'

const FailureSchema = z.object({
  data: z.array(z.never()),
  error: z.string().min(1),
})
const SourceSchema = z.object({
  data: z.array(
    z.object({ id: z.string(), fileName: z.string(), mediaType: z.string() }),
  ),
  error: z.literal(''),
})
const KeybindingsSchema = z.object({
  overrides: z.unknown(),
  updatedAt: z.string().nullable(),
})
const ImportSchema = z.object({
  data: z.array(z.object({ id: z.string(), name: z.string() })),
  error: z.literal(''),
})

test.describe.configure({ mode: 'serial', timeout: 120_000 })

let owner: APIRequestContext
let other: APIRequestContext
let visitor: APIRequestContext
let png: Buffer
let sourceId = ''
let documentId = ''
let documentRender = ''
let workflowId = ''
let workflowRender = ''
let runId = ''
let resultId = ''
let lutId = ''
let failedRunId = ''

async function asUser(
  storageState: string | undefined,
): Promise<APIRequestContext> {
  return playwrightRequest.newContext({
    baseURL: E2E_ORIGIN,
    storageState: storageState ?? { cookies: [], origins: [] },
  })
}

/** A failure answers in the project's shape, with a message for people and nothing from the server's insides. */
async function expectFailure(
  response: APIResponse,
  status: number,
): Promise<string> {
  expect(response.status(), response.url()).toBe(status)
  const text = await response.text()
  expect(text).not.toMatch(/at .+\.(ts|js):\d+|node_modules|SQLITE|\/home\//)
  return FailureSchema.parse(JSON.parse(text)).error
}

/** The routes that give one of the owner's files, each with what a refusal must not reveal. */
function ownedFiles(): ReadonlyArray<string> {
  return [
    `/api/sources/${sourceId}`,
    `/api/preview-copies/sources/${sourceId}/info`,
    `/api/preview-copies/sources/${sourceId}/tiles/0_0_0`,
    documentRender,
    `/api/documents/${documentId}/bundle`,
    `/api/results/${resultId}`,
    `/api/workflow-runs/${runId}/archive`,
    workflowRender,
    `/api/luts/${lutId}`,
    `/api/luts/${lutId}/cube`,
    `/api/luts/${lutId}/hald`,
  ]
}

async function upload(
  context: APIRequestContext,
  body: Buffer,
  headers: Record<string, string>,
): Promise<APIResponse> {
  return context.post('/api/sources', { data: body, headers })
}

async function runFinished(
  id: string,
): Promise<z.infer<typeof RunsResult>['runs'][number]> {
  let found: z.infer<typeof RunsResult>['runs'][number] | undefined
  await expect
    .poll(
      async () => {
        const { runs } = await cliResult(
          DATA,
          ['workflow', 'runs', '--workflow', workflowId, ...USER],
          RunsResult,
        )
        found = runs.find((run) => run.id === id)
        return found?.state
      },
      { timeout: RUN_TIMEOUT },
    )
    .not.toBe('running')
  if (found === undefined) throw new Error(`Run ${id} is gone.`)
  return found
}

test.beforeAll(async ({ playwright }) => {
  owner = await asUser(OWNER.authFile)
  other = await asUser(OTHER.authFile)
  visitor = await asUser(undefined)
  png = await sharp({
    create: { width: 48, height: 32, channels: 3, background: '#7744aa' },
  })
    .png()
    .toBuffer()

  const manifest: Manifest = JSON.parse(
    readFileSync(OWNER.manifestFile, 'utf8'),
  )
  const seeded = manifest['blur-default']
  if (seeded === undefined) throw new Error('The owner has no document.')
  documentId = seeded

  // The address of a render is only known to the page that asked for it. A
  // browser with no GPU asks the server for the canvas's preview (decision 13
  // of the browser preview to-do), where an engine would draw it itself.
  const browser = await playwright.chromium.launch({
    args: [...CHROMIUM_NO_GPU_ARGS],
  })
  try {
    const page = await browser.newPage({
      baseURL: E2E_ORIGIN,
      storageState: OWNER.authFile,
    })
    const rendered = page.waitForResponse(
      (response) =>
        response.url().includes('/renders/preview/') && response.ok(),
      { timeout: RUN_TIMEOUT },
    )
    await page.goto(`/documents/${documentId}`)
    documentRender = new URL((await rendered).url()).pathname
  } finally {
    await browser.close()
  }
})

test.afterAll(async () => {
  await Promise.all([owner.dispose(), other.dispose(), visitor.dispose()])
})

test('POST /api/sources stores an image for its owner, once however often it is sent', async () => {
  const headers = {
    'Content-Type': 'image/png',
    'X-File-Name': encodeURIComponent('api photo.png'),
  }
  const created = await upload(owner, png, headers)
  expect(created.status()).toBe(201)
  const [source] = SourceSchema.parse(await created.json()).data
  expect(source).toMatchObject({
    fileName: 'api photo.png',
    mediaType: 'image/png',
  })
  sourceId = source?.id ?? ''

  const again = SourceSchema.parse(
    await (await upload(owner, png, headers)).json(),
  )
  expect(again.data[0]?.id).toBe(sourceId)
})

test('POST /api/sources refuses what is not an image it takes, or not named, or from nobody', async () => {
  const named = { 'X-File-Name': 'a.png' }
  expect(
    await expectFailure(
      await upload(owner, png, { ...named, 'Content-Type': 'text/plain' }),
      422,
    ),
  ).toContain('Use one of')
  expect(
    await expectFailure(
      await upload(owner, Buffer.from('not really a picture at all'), {
        ...named,
        'Content-Type': 'image/png',
      }),
      422,
    ),
  ).toBe('That file is not the kind of image its type says it is.')
  expect(
    await expectFailure(
      await upload(owner, png, { 'Content-Type': 'image/png' }),
      422,
    ),
  ).toContain('X-File-Name')
  await expectFailure(
    await upload(visitor, png, { ...named, 'Content-Type': 'image/png' }),
    401,
  )
})

test('GET /api/sources/<id> gives the image as it was uploaded, safely', async () => {
  const response = await owner.get(`/api/sources/${sourceId}`)
  expect(response.status()).toBe(200)
  expect(Buffer.from(await response.body()).equals(png)).toBe(true)
  expect(response.headers()).toMatchObject({
    'content-type': 'image/png',
    'x-content-type-options': 'nosniff',
    'content-security-policy': "default-src 'none'; sandbox",
  })
  expect(response.headers()['cache-control']).toMatch(/^private,.*immutable/)
})

test('GET /api/preview-copies/sources/<id>/info and /tiles/<tile> give the image in lossless tiles the browser draws from, kept for a long time', async () => {
  const base = `/api/preview-copies/sources/${sourceId}`
  const info = await owner.get(`${base}/info`)
  expect(info.status()).toBe(200)
  expect(info.headers()['cache-control']).toMatch(/^private,.*immutable/)
  expect(await info.json()).toEqual({ width: 48, height: 32, tileSize: 512 })

  const response = await owner.get(`${base}/tiles/0_0_0`)
  expect(response.status()).toBe(200)
  expect(response.headers()).toMatchObject({
    'content-type': 'image/webp',
    'x-content-type-options': 'nosniff',
  })
  expect(response.headers()['cache-control']).toMatch(/^private,.*immutable/)
  const tile = Buffer.from(await response.body())
  const [copied, original] = await Promise.all([
    sharp(tile).ensureAlpha().raw().toBuffer({ resolveWithObject: true }),
    sharp(png).ensureAlpha().raw().toBuffer({ resolveWithObject: true }),
  ])
  expect(copied.info).toMatchObject({ width: 48, height: 32 })
  expect(copied.data.equals(original.data)).toBe(true)

  for (const name of ['0_1_0', '1_0_0', 'not-a-tile']) {
    expect(
      await expectFailure(await owner.get(`${base}/tiles/${name}`), 404),
    ).toBe('That tile does not exist.')
  }
})

test('GET /api/preview-copies/results/<key>/info and /tiles/<tile> answer a key with no AI result as missing', async () => {
  for (const key of ['f'.repeat(64), 'not-a-key']) {
    for (const part of ['info', 'tiles/0_0_0']) {
      expect(
        await expectFailure(
          await owner.get(`/api/preview-copies/results/${key}/${part}`),
          404,
        ),
      ).toBe('That AI result does not exist.')
    }
  }
  await expectFailure(
    await visitor.get(`/api/preview-copies/results/${'f'.repeat(64)}/info`),
    401,
  )
})

test('GET /api/documents/<id>/pictures/<key>/info and /tiles/<tile> answer a picture that was never made as missing', async () => {
  const base = `/api/documents/${documentId}/pictures/${'f'.repeat(64)}`
  for (const part of ['info', 'tiles/0_0_0']) {
    expect(await expectFailure(await owner.get(`${base}/${part}`), 404)).toBe(
      'That picture is not available. Request it again.',
    )
  }
  await expectFailure(await visitor.get(`${base}/info`), 401)
})

test('GET /api/documents/<id>/renders/<kind>/<key> gives the picture the editor shows', async () => {
  const response = await owner.get(documentRender)
  expect(response.status()).toBe(200)
  expect(response.headers()['content-type']).toBe('image/webp')
  await expectFailure(
    await owner.get(
      documentRender.replace('/renders/preview/', '/renders/poster/'),
    ),
    404,
  )
})

test('GET /api/documents/<id>/bundle and POST /api/documents/import take a document out and bring it back', async () => {
  const bundle = await owner.get(`/api/documents/${documentId}/bundle`)
  expect(bundle.status()).toBe(200)
  expect(bundle.headers()['content-disposition']).toMatch(
    /^attachment; filename=/,
  )
  const file = Buffer.from(await bundle.body())

  const imported = await owner.post('/api/documents/import', {
    data: file,
    headers: { 'Content-Type': bundle.headers()['content-type'] ?? '' },
  })
  expect(imported.status()).toBe(201)
  const [document] = ImportSchema.parse(await imported.json()).data
  expect(document?.id).not.toBe(documentId)

  expect(
    await expectFailure(
      await owner.post('/api/documents/import', {
        data: file,
        headers: { 'Content-Type': 'application/json' },
      }),
      422,
    ),
  ).toBe('Send a document file.')
  await expectFailure(
    await owner.post('/api/documents/import', {
      data: Buffer.from('not a zip'),
      headers: { 'Content-Type': bundle.headers()['content-type'] ?? '' },
    }),
    422,
  )
  await expectFailure(
    await visitor.post('/api/documents/import', {
      data: file,
      headers: { 'Content-Type': bundle.headers()['content-type'] ?? '' },
    }),
    401,
  )
})

test('GET /api/results/<id> and /api/workflow-runs/<id>/archive give a run’s images', async ({
  browser,
}, testInfo) => {
  const name = uniqueName(testInfo, 'Api run')
  const created = await cliResult(
    DATA,
    [
      'workflow',
      'create',
      name,
      '--sources',
      sourceId,
      '--steps',
      '[{"op":"flip"},{"op":"median","options":{"size":3}}]',
      ...USER,
    ],
    WorkflowResult,
  )
  workflowId = created.workflow.id
  const queued = RunsResult.shape.runs.element.parse(
    (
      await cliResult(
        DATA,
        ['workflow', 'run', workflowId, ...USER],
        z.object({ run: z.unknown() }),
      )
    ).run,
  )
  const finished = await runFinished(queued.id)
  expect(finished.state).toBe('done')
  runId = finished.id
  resultId = finished.items[0]?.resultIds[0] ?? ''

  const result = await owner.get(`/api/results/${resultId}`)
  expect(result.status()).toBe(200)
  expect(result.headers()).toMatchObject({
    'content-type': 'image/png',
    'content-disposition': expect.stringContaining('api%20photo.png'),
    'cache-control': 'private, no-cache',
  })
  const flipped = await sharp(Buffer.from(await result.body())).metadata()
  expect(flipped).toMatchObject({ width: 48, height: 32 })

  const archive = await owner.get(`/api/workflow-runs/${runId}/archive`)
  expect(archive.status()).toBe(200)
  expect(archive.headers()['content-type']).toBe('application/zip')
  expect(archive.headers()['content-disposition']).toContain(
    `${encodeURIComponent(name)}.zip`,
  )
  expect(
    Buffer.from(await archive.body())
      .subarray(0, 2)
      .toString(),
  ).toBe('PK')

  const page = await browser.newPage({ storageState: OWNER.authFile })
  await page.goto(`/workflows/${workflowId}`)
  // Median has no browser version, so its node picture is the server's (decision 37).
  const picture = page.locator('img[src*="/api/workflows/"]').first()
  await picture.waitFor({ timeout: RUN_TIMEOUT })
  workflowRender = (await picture.getAttribute('src')) ?? ''
  await page.close()
  const render = await owner.get(workflowRender)
  expect(render.status()).toBe(200)
  expect(render.headers()['content-type']).toBe('image/webp')

  // A run in which nothing was finished has nothing to put in a zip.
  const failing = await cliResult(
    DATA,
    [
      'workflow',
      'update',
      workflowId,
      '--steps',
      '[{"op":"extract","options":{"left":0,"top":0,"width":500,"height":500}}]',
      ...USER,
    ],
    WorkflowResult,
  )
  expect(failing.workflow.pipeline.steps).toHaveLength(2)
  const failed = RunsResult.shape.runs.element.parse(
    (
      await cliResult(
        DATA,
        ['workflow', 'run', workflowId, ...USER],
        z.object({ run: z.unknown() }),
      )
    ).run,
  )
  failedRunId = failed.id
  expect((await runFinished(failedRunId)).state).toBe('failed')
  await expectFailure(
    await owner.get(`/api/workflow-runs/${failedRunId}/archive`),
    422,
  )
})

test('POST /api/luts keeps a LUT for its owner, and the LUT routes give it back', async () => {
  const data = Buffer.from(cubeFile(4, (value) => value))
  const headers = { 'X-File-Name': 'api.cube' }
  await expectFailure(await visitor.post('/api/luts', { data, headers }), 401)
  await expectFailure(
    await owner.post('/api/luts', {
      data: Buffer.from('not a LUT'),
      headers,
    }),
    422,
  )

  const imported = await owner.post('/api/luts', { data, headers })
  expect(imported.status()).toBe(201)
  const [lut] = ImportSchema.parse(await imported.json()).data
  lutId = lut?.id ?? ''

  const stored = await owner.get(`/api/luts/${lutId}`)
  expect(stored.status()).toBe(200)
  expect(stored.headers()['content-type']).toBe('application/octet-stream')
  const cube = await owner.get(`/api/luts/${lutId}/cube`)
  expect(cube.headers()['content-disposition']).toContain('api.cube')
  expect(await cube.text()).toContain('LUT_3D_SIZE 4')
  const hald = await owner.get(`/api/luts/${lutId}/hald`)
  expect(hald.headers()['content-type']).toBe('image/png')
  await expectFailure(await owner.get(`/api/luts/${lutId}/3dl`), 404)
})

test('every file route refuses someone who is not signed in', async () => {
  for (const route of ownedFiles()) {
    expect(await expectFailure(await visitor.get(route), 401), route).not.toBe(
      '',
    )
  }
})

test('every file route answers another User as if the file did not exist', async () => {
  for (const route of ownedFiles()) {
    const refused = await other.get(route)
    expect(refused.status(), route).toBe(404)
    const unknown = await other.get(
      route.replace(/[0-9a-f]{8}-[0-9a-f-]{27}/, UNKNOWN_ID),
    )
    expect(unknown.status(), route).toBe(404)
    expect(await expectFailure(refused, 404), route).toBe(
      await expectFailure(unknown, 404),
    )
  }
})

test('the routes take only the methods they have, and say which', async () => {
  for (const [method, route, allowed] of [
    ['DELETE', `/api/sources/${sourceId}`, 'GET'],
    ['POST', `/api/preview-copies/sources/${sourceId}/info`, 'GET'],
    ['GET', '/api/sources', 'POST'],
    ['POST', `/api/results/${resultId}`, 'GET'],
    ['PUT', '/api/documents/import', 'POST'],
    ['PATCH', `/api/workflow-runs/${runId}/archive`, 'GET'],
    ['GET', '/api/luts', 'POST'],
    ['DELETE', `/api/luts/${lutId}`, 'GET'],
    ['POST', `/api/luts/${lutId}/cube`, 'GET'],
  ] as const) {
    const response = await owner.fetch(route, { method })
    expect(response.headers()['allow'], `${method} ${route}`).toBe(allowed)
    expect(await expectFailure(response, 405)).toBe(`Use ${allowed} here.`)
  }
  expect((await owner.get(`/api/sources/${sourceId}`)).status()).toBe(200)
})

test('an address under /api that no route has is a 404 in the same shape', async () => {
  for (const method of ['GET', 'POST', 'DELETE']) {
    const response = await owner.fetch('/api/nothing-here/at-all', { method })
    expect(await expectFailure(response, 404)).toBe(
      'There is nothing at this address.',
    )
  }
})

test('the API at /api/v1 saves a change once, refuses one made on what it replaced, and names each request', async () => {
  const address = '/api/v1/keybindings'
  const before = KeybindingsSchema.parse(
    await (await owner.get(address)).json(),
  )
  const change = {
    revision: before.updatedAt,
    overrides: { version: 1, bindings: { 'view.fit': ['alt+shift+f9'] } },
  }

  const saved = await owner.put(address, { data: change })
  expect(saved.status()).toBe(200)
  const { updatedAt } = KeybindingsSchema.parse(await saved.json())
  const refused = await owner.put(address, { data: change })
  expect(refused.status()).toBe(409)
  expect(await refused.json()).toMatchObject({
    code: 'out_of_date',
    requestId: refused.headers()['x-request-id'],
  })
  expect(saved.headers()['x-request-id']).not.toBe(
    refused.headers()['x-request-id'],
  )

  const restored = await owner.put(address, {
    data: { revision: updatedAt, overrides: before.overrides },
  })
  expect(restored.status()).toBe(200)
})

test('the API at /api/v1 refuses another site, a visitor and a method it does not have, each with its code', async () => {
  const address = '/api/v1/keybindings'
  const crossSite = await owner.put(address, {
    data: {},
    headers: { 'Sec-Fetch-Site': 'cross-site', Origin: 'https://evil.example' },
  })
  expect(crossSite.status()).toBe(403)
  expect(await crossSite.json()).toMatchObject({ code: 'cross_site_request' })
  const signedOut = await visitor.get(address)
  expect(signedOut.status()).toBe(401)
  expect(await signedOut.json()).toMatchObject({ code: 'sign_in_required' })
  const wrongMethod = await owner.delete(address)
  expect(wrongMethod.headers()['allow']).toBe('GET, PUT')
  expect(await wrongMethod.json()).toMatchObject({ code: 'method_not_allowed' })
})
