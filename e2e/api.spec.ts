import { readFileSync } from 'node:fs'

import { expect, request as playwrightRequest, test } from '@playwright/test'
import type { APIRequestContext, APIResponse } from '@playwright/test'
import sharp from 'sharp'
import { z } from 'zod'

import { E2E_METRICS_TOKEN, E2E_ORIGIN } from '../playwright.config.ts'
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
const ImageSchema = z.object({
  id: z.string(),
  fileName: z.string(),
  mediaType: z.string(),
})
const KeybindingsSchema = z.object({
  overrides: z.unknown(),
  updatedAt: z.string().nullable(),
})
const DocumentSchema = z.object({ id: z.string(), name: z.string() })

const MadeKeySchema = z.object({ id: z.string(), token: z.string() })

const ImportedLutSchema = z.object({ id: z.string(), name: z.string() })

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
    `/api/v1/images/${sourceId}/file`,
    `/api/v1/preview-copies/images/${sourceId}`,
    `/api/v1/preview-copies/images/${sourceId}/tiles/0_0_0`,
    documentRender,
    `/api/v1/documents/${documentId}/file`,
    `/api/v1/results/${resultId}/file`,
    `/api/v1/runs/${runId}/file`,
    workflowRender,
    `/api/v1/luts/${lutId}/file`,
    `/api/v1/luts/${lutId}/file?format=cube`,
    `/api/v1/luts/${lutId}/file?format=hald`,
  ]
}

async function upload(
  context: APIRequestContext,
  body: Buffer,
  headers: Record<string, string>,
): Promise<APIResponse> {
  return context.post('/api/v1/images', { data: body, headers })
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

test('POST /api/v1/images stores an image for its owner, once however often it is sent', async () => {
  const headers = {
    'Content-Type': 'image/png',
    'X-File-Name': encodeURIComponent('api photo.png'),
  }
  const created = await upload(owner, png, headers)
  expect(created.status()).toBe(201)
  const source = ImageSchema.parse(await created.json())
  expect(source).toMatchObject({
    fileName: 'api photo.png',
    mediaType: 'image/png',
  })
  sourceId = source.id

  const again = ImageSchema.parse(
    await (await upload(owner, png, headers)).json(),
  )
  expect(again.id).toBe(sourceId)
})

test('POST /api/v1/images refuses what is not an image it takes, or not named, or from nobody', async () => {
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
      400,
    ),
  ).not.toBe('')
  await expectFailure(
    await upload(visitor, png, { ...named, 'Content-Type': 'image/png' }),
    401,
  )
})

test('GET /api/v1/images/<id>/file gives the image as it was uploaded, safely', async () => {
  const response = await owner.get(`/api/v1/images/${sourceId}/file`)
  expect(response.status()).toBe(200)
  expect(Buffer.from(await response.body()).equals(png)).toBe(true)
  expect(response.headers()).toMatchObject({
    'content-type': 'image/png',
    'x-content-type-options': 'nosniff',
    'content-security-policy': "default-src 'none'; sandbox",
  })
  expect(response.headers()['cache-control']).toMatch(/^private,.*immutable/)
})

test('GET /api/v1/preview-copies/images/<id> and its /tiles/<tile> give the image in lossless tiles the browser draws from, kept for a long time', async () => {
  const base = `/api/v1/preview-copies/images/${sourceId}`
  const info = await owner.get(base)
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

test('GET /api/v1/preview-copies/ai-results/<key> and its /tiles/<tile> answer a key with no AI result as missing', async () => {
  for (const key of ['f'.repeat(64), 'not-a-key']) {
    for (const part of ['', '/tiles/0_0_0']) {
      expect(
        await expectFailure(
          await owner.get(`/api/v1/preview-copies/ai-results/${key}${part}`),
          404,
        ),
      ).toBe('That AI result does not exist.')
    }
  }
  await expectFailure(
    await visitor.get(`/api/v1/preview-copies/ai-results/${'f'.repeat(64)}`),
    401,
  )
})

test('GET /api/v1/documents/<id>/pictures/<key> and its /tiles/<tile> answer a picture that was never made as missing', async () => {
  const base = `/api/v1/documents/${documentId}/pictures/${'f'.repeat(64)}`
  for (const part of ['', '/tiles/0_0_0']) {
    expect(await expectFailure(await owner.get(`${base}${part}`), 404)).toBe(
      'That picture is not available. Request it again.',
    )
  }
  await expectFailure(await visitor.get(base), 401)
})

test('GET /api/v1/documents/<id>/renders/<kind>/<key> gives the picture the editor shows', async () => {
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

test('GET /api/v1/documents/<id>/file and POST /api/v1/documents/import take a document out and bring it back', async () => {
  const bundle = await owner.get(`/api/v1/documents/${documentId}/file`)
  expect(bundle.status()).toBe(200)
  expect(bundle.headers()['content-disposition']).toMatch(
    /^attachment; filename=/,
  )
  const file = Buffer.from(await bundle.body())

  const imported = await owner.post('/api/v1/documents/import', {
    data: file,
    headers: { 'Content-Type': bundle.headers()['content-type'] ?? '' },
  })
  expect(imported.status()).toBe(201)
  const document = DocumentSchema.parse(await imported.json())
  expect(document.id).not.toBe(documentId)

  await expectFailure(
    await owner.post('/api/v1/documents/import', {
      data: file,
      headers: { 'Content-Type': 'application/json' },
    }),
    422,
  )
  await expectFailure(
    await owner.post('/api/v1/documents/import', {
      data: Buffer.from('not a zip'),
      headers: { 'Content-Type': bundle.headers()['content-type'] ?? '' },
    }),
    422,
  )
  await expectFailure(
    await visitor.post('/api/v1/documents/import', {
      data: file,
      headers: { 'Content-Type': bundle.headers()['content-type'] ?? '' },
    }),
    401,
  )
})

test('GET /api/v1/results/<id>/file and /api/v1/runs/<id>/file give a run’s images', async ({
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

  const result = await owner.get(`/api/v1/results/${resultId}/file`)
  expect(result.status()).toBe(200)
  expect(result.headers()).toMatchObject({
    'content-type': 'image/png',
    'content-disposition': expect.stringContaining('api%20photo.png'),
    'cache-control': 'private, no-cache',
  })
  const flipped = await sharp(Buffer.from(await result.body())).metadata()
  expect(flipped).toMatchObject({ width: 48, height: 32 })

  const archive = await owner.get(`/api/v1/runs/${runId}/file`)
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
  const picture = page.locator('img[src*="/api/v1/workflows/"]').first()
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
  await expectFailure(await owner.get(`/api/v1/runs/${failedRunId}/file`), 422)
})

test('POST /api/v1/luts keeps a LUT for its owner, and the LUT routes give it back', async () => {
  const data = Buffer.from(cubeFile(4, (value) => value))
  const headers = { 'X-File-Name': 'api.cube' }
  await expectFailure(
    await visitor.post('/api/v1/luts', { data, headers }),
    401,
  )
  await expectFailure(
    await owner.post('/api/v1/luts', {
      data: Buffer.from('not a LUT'),
      headers,
    }),
    422,
  )

  const imported = await owner.post('/api/v1/luts', { data, headers })
  expect(imported.status()).toBe(201)
  lutId = ImportedLutSchema.parse(await imported.json()).id

  const stored = await owner.get(`/api/v1/luts/${lutId}/file`)
  expect(stored.status()).toBe(200)
  expect(stored.headers()['content-type']).toBe('application/octet-stream')
  const cube = await owner.get(`/api/v1/luts/${lutId}/file?format=cube`)
  expect(cube.headers()['content-disposition']).toContain('api.cube')
  expect(await cube.text()).toContain('LUT_3D_SIZE 4')
  const hald = await owner.get(`/api/v1/luts/${lutId}/file?format=hald`)
  expect(hald.headers()['content-type']).toBe('image/png')
  await expectFailure(
    await owner.get(`/api/v1/luts/${lutId}/file?format=3dl`),
    422,
  )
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
    ['POST', `/api/v1/preview-copies/images/${sourceId}`, 'GET'],
    ['POST', `/api/v1/results/${resultId}/file`, 'GET'],
  ] as const) {
    const response = await owner.fetch(route, { method })
    expect(response.headers()['allow'], `${method} ${route}`).toBe(allowed)
    expect(await expectFailure(response, 405)).toBe(`Use ${allowed} here.`)
  }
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

test('an API key acts for its owner from outside the browser: read only or in full, never on the account, and not once it is cancelled', async () => {
  const make = async (
    access: string,
  ): Promise<{ id: string; token: string }> => {
    const response = await owner.post('/api/v1/api-keys', {
      data: { name: `E2E ${access}`, access },
    })
    expect(response.status()).toBe(201)
    expect(response.headers()['cache-control']).toBe('no-store')
    return MadeKeySchema.parse(await response.json())
  }
  const reads = await make('read')
  const all = await make('full')
  const asKey = ({ token }: { token: string }) => ({
    Authorization: `Bearer ${token}`,
  })
  const address = `/api/v1/documents/${documentId}`

  for (const key of [reads, all]) {
    const read = await visitor.get(address, { headers: asKey(key) })
    expect(read.status()).toBe(200)
    expect(read.headers()['ratelimit-policy']).toContain('"default"')
    const keys = await visitor.get('/api/v1/api-keys', { headers: asKey(key) })
    expect(keys.status()).toBe(403)
    expect(await keys.json()).toMatchObject({ code: 'person_only' })
    const account = await visitor.post('/api/auth/update-user', {
      data: { name: 'Mallory' },
      headers: { ...asKey(key), Origin: E2E_ORIGIN },
    })
    expect(account.status()).toBe(401)
  }

  const workflow = { data: { name: 'Made with a key' } }
  const refused = await visitor.post('/api/v1/workflows', {
    ...workflow,
    headers: asKey(reads),
  })
  expect(refused.status()).toBe(403)
  expect(await refused.json()).toMatchObject({ code: 'read_only_key' })
  const made = await visitor.post('/api/v1/workflows', {
    ...workflow,
    // An app that is not a browser may name an origin of its own; with a key that is no forgery.
    headers: { ...asKey(all), Origin: 'app://desktop' },
  })
  expect(made.status()).toBe(201)
  const { id } = DocumentSchema.parse(await made.json())
  expect((await other.get(`/api/v1/workflows/${id}`)).status()).toBe(404)
  expect((await owner.delete(`/api/v1/workflows/${id}`)).status()).toBe(204)

  for (const key of [reads, all]) {
    expect((await owner.delete(`/api/v1/api-keys/${key.id}`)).status()).toBe(
      204,
    )
    // The owner's own cookie is sent too, and does not stand in for the key.
    const gone = await owner.get(address, { headers: asKey(key) })
    expect(gone.status()).toBe(401)
    expect(await gone.json()).toMatchObject({ code: 'invalid_api_key' })
  }
})

test('anyone can read how to use the API', async ({ browser }) => {
  const document = await visitor.get('/api/v1/openapi.json')
  expect(document.status()).toBe(200)
  expect(await document.json()).toMatchObject({
    info: { title: 'Lemonify' },
    paths: { '/documents': {} },
  })
  const page = await browser.newPage({ baseURL: E2E_ORIGIN })
  await page.goto('/developers')
  await expect(page.getByRole('heading', { name: 'Signing in' })).toBeVisible()
  const keys = page.getByRole('region', { name: 'API keys' })
  await keys.getByText('POST /api-keys').click()
  await expect(keys.getByText(/Only you, signed in/)).toBeVisible()
  await page.close()
})

test('a person makes a key on the website, sees it once and cancels it', async ({
  browser,
}) => {
  const page = await browser.newPage({
    baseURL: E2E_ORIGIN,
    storageState: OWNER.authFile,
  })
  await page.goto('/')
  await page.getByRole('menuitem', { name: 'Account' }).click()
  await page.getByRole('menuitem', { name: 'API keys…' }).click()
  const dialog = page.getByRole('dialog', { name: 'API keys' })
  await dialog.getByLabel('Name').fill('From the website')
  await dialog.getByRole('button', { name: 'Make key' }).click()
  const token = await dialog
    .getByLabel('The key From the website', { exact: true })
    .inputValue()
  const me = await visitor.get('/api/v1/users/me', {
    headers: { Authorization: `Bearer ${token}` },
  })
  expect(me.status()).toBe(200)

  await dialog.getByRole('button', { name: 'Done' }).click()
  await expect(
    dialog.getByLabel('The key From the website', { exact: true }),
  ).toHaveCount(0)
  await dialog
    .getByRole('button', { name: 'Cancel the key From the website' })
    .click()
  await page
    .getByRole('alertdialog')
    .getByRole('button', { name: 'Cancel key' })
    .click()
  await expect(dialog.getByText('From the website')).toHaveCount(0)
  await expect
    .poll(async () =>
      (
        await visitor.get('/api/v1/users/me', {
          headers: { Authorization: `Bearer ${token}` },
        })
      ).status(),
    )
    .toBe(401)
  await page.close()
})

test('an agent finds out how to sign in, and one nobody knows gets nowhere', async ({
  browser,
}) => {
  const asked = await visitor.post('/mcp', {
    data: { jsonrpc: '2.0', id: 1, method: 'tools/list' },
  })
  expect(asked.status()).toBe(401)
  const about = `${E2E_ORIGIN}/.well-known/oauth-protected-resource/mcp`
  expect(asked.headers()['www-authenticate']).toContain(about)
  expect(await (await visitor.get(about)).json()).toMatchObject({
    resource: `${E2E_ORIGIN}/mcp`,
    authorization_servers: [`${E2E_ORIGIN}/api/auth`],
  })
  const server = await visitor.get(
    '/.well-known/oauth-authorization-server/api/auth',
  )
  expect(await server.json()).toMatchObject({
    client_id_metadata_document_supported: true,
  })
  expect((await visitor.get('/mcp')).status()).toBe(405)
  // The owner's cookie is no way in.
  expect((await owner.post('/mcp', { data: {} })).status()).toBe(401)

  const page = await browser.newPage({ baseURL: E2E_ORIGIN })
  const query = new URLSearchParams({
    response_type: 'code',
    client_id: 'https://localhost/client.json',
    redirect_uri: 'https://localhost/callback',
    scope: 'read',
    state: 'abc',
    code_challenge: 'a'.repeat(43),
    code_challenge_method: 'S256',
  })
  await page.goto(`/api/auth/oauth2/authorize?${query}`)
  await expect(
    page.getByRole('heading', { name: 'The agent could not connect' }),
  ).toBeVisible()
  await page.close()
})

test('a person sees where to connect an agent, and that they approved none', async ({
  browser,
}) => {
  const page = await browser.newPage({
    baseURL: E2E_ORIGIN,
    storageState: OWNER.authFile,
  })
  await page.goto('/')
  await page.getByRole('menuitem', { name: 'Account' }).click()
  await page.getByRole('menuitem', { name: 'Agents…' }).click()
  const dialog = page.getByRole('dialog', { name: 'Agents' })
  await expect(dialog.getByLabel('Address for agents (MCP)')).toHaveValue(
    `${E2E_ORIGIN}/mcp`,
  )
  await expect(dialog.getByText('You have approved no agents.')).toBeVisible()
  await page.goto('/approve-agent')
  await expect(
    page.getByRole('heading', { name: 'This request is over' }),
  ).toBeVisible()
  await page.close()
})

test('anyone can ask whether the website works, and only a program with the token how busy it is', async () => {
  const up = await visitor.get('/health')
  expect(up.status()).toBe(200)
  expect(up.headers()['cache-control']).toBe('no-store')
  const ready = await visitor.get('/health/ready')
  expect(ready.status()).toBe(200)
  expect(await ready.json()).toEqual({
    status: 'ok',
    checks: { website: 'ok', database: 'ok', valkey: 'ok', workers: 'ok' },
  })

  expect((await visitor.get('/metrics')).status()).toBe(401)
  expect((await owner.get('/metrics')).status()).toBe(401)
  const metrics = await visitor.get('/metrics', {
    headers: { Authorization: `Bearer ${E2E_METRICS_TOKEN}` },
  })
  expect(metrics.status()).toBe(200)
  const text = await metrics.text()
  expect(text).toContain('lemonify_queue_readable 1')
  expect(text).toMatch(/lemonify_requests_total\{[^}]*\/api\/v1\/documents/)
  expect(text).not.toContain(documentId)
})

test('a person makes a webhook, sees its secret once and removes it, and finds both in their activity', async ({
  browser,
}) => {
  for (const url of [
    'https://127.0.0.1/',
    'https://localhost/',
    'http://1.1.1.1/',
  ]) {
    const refused = await owner.post('/api/v1/webhooks', {
      data: { url, events: ['run.finished'] },
    })
    expect(refused.status(), url).toBe(422)
    expect(await refused.json()).toMatchObject({ field: 'url' })
  }

  const page = await browser.newPage({
    baseURL: E2E_ORIGIN,
    storageState: OWNER.authFile,
  })
  await page.goto('/')
  await page.getByRole('menuitem', { name: 'Account' }).click()
  await page.getByRole('menuitem', { name: 'Webhooks…' }).click()
  const dialog = page.getByRole('dialog', { name: 'Webhooks' })
  // An address on the internet that needs no name looked up. It is removed before anything is sent.
  const address = 'https://1.1.1.1/e2e'
  await dialog.getByLabel('Address').fill(address)
  await dialog.getByRole('button', { name: 'Make webhook' }).click()
  await expect(
    dialog.getByLabel('What its messages are signed with', { exact: true }),
  ).toHaveValue(/^whsec_/)
  await dialog.getByRole('button', { name: 'Done' }).click()
  const row = dialog.getByRole('listitem', { name: address })
  await expect(row).toContainText('No message taken yet')
  await row.getByRole('button', { name: 'Remove' }).click()
  await page.getByRole('button', { name: 'Remove webhook' }).click()
  await expect(dialog.getByText('You have no webhooks.')).toBeVisible()
  await page.keyboard.press('Escape')

  await page.getByRole('menuitem', { name: 'Account' }).click()
  await page.getByRole('menuitem', { name: 'Activity…' }).click()
  const activity = page.getByRole('dialog', { name: 'Activity' })
  await expect(activity.getByText('Removed the webhook 1.1.1.1')).toBeVisible()
  await expect(activity.getByText('Made the webhook 1.1.1.1')).toBeVisible()
  await page.close()
})
