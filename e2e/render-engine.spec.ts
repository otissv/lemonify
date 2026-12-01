import { readFileSync } from 'node:fs'

import { expect, test } from '@playwright/test'
import type { Page, PlaywrightWorkerArgs } from '@playwright/test'

import { E2E_ORIGIN } from '../playwright.config.ts'
import { CHROMIUM_NO_GPU_ARGS } from '../src/features/render-engine/testing/browser-launch.ts'
import { AUTH_FILE, MANIFEST_FILE } from './global-setup.ts'
import type { Manifest } from './seed.ts'

const manifest: Manifest = JSON.parse(readFileSync(MANIFEST_FILE, 'utf8'))

const ENGINE = '[data-render-engine]'
const RENDERED_PICTURE = '[data-slot="canvas"] img[src*="/renders/preview/"]'
const START_TIMEOUT = 30_000

async function openDocument(page: Page): Promise<void> {
  const documentId = manifest['blur-default']
  if (documentId === undefined) throw new Error('No document for blur-default.')
  await page.goto(`/documents/${documentId}`)
}

/** The engine the editor picked, once it has picked one. */
async function pickedEngine(page: Page): Promise<string | null> {
  const engine = page.locator(ENGINE)
  await expect(engine).not.toHaveAttribute('data-render-engine', 'starting', {
    timeout: START_TIMEOUT,
  })
  return engine.getAttribute('data-render-engine')
}

/**
 * Opens a document in a Chromium of its own, started with these flags, since
 * launch options cannot change within a spec's worker.
 */
async function engineInChromium(
  playwright: PlaywrightWorkerArgs['playwright'],
  args: ReadonlyArray<string>,
  check: (page: Page) => Promise<void>,
): Promise<void> {
  const browser = await playwright.chromium.launch({ args: [...args] })
  try {
    const context = await browser.newContext({
      baseURL: E2E_ORIGIN,
      storageState: AUTH_FILE,
    })
    const page = await context.newPage()
    await openDocument(page)
    await check(page)
  } finally {
    await browser.close()
  }
}

/**
 * The editor starts the browser engine when it opens: WebGPU where it
 * starts, WebGL 2 where it does not, and today's server previews where
 * neither does (decisions 1 and 13). Chromium runs with WebGPU switched on
 * and Firefox has only WebGL 2 (decision 15).
 */
test.describe('the engine the editor picks', () => {
  test('is WebGPU in Chromium and WebGL 2 in Firefox', async ({
    page,
    browserName,
  }) => {
    await openDocument(page)
    expect(await pickedEngine(page)).toBe(
      browserName === 'firefox' ? 'webgl2' : 'webgpu',
    )
  })

  test.describe('in Chromium', () => {
    test.skip(({ browserName }) => browserName !== 'chromium', 'Chromium flags')

    test('without WebGPU is WebGL 2', async ({ playwright }) => {
      await engineInChromium(playwright, [], async (page) => {
        expect(await pickedEngine(page)).toBe('webgl2')
      })
    })

    test('with no GPU at all is the server previews, which the canvas still shows', async ({
      playwright,
    }) => {
      await engineInChromium(playwright, CHROMIUM_NO_GPU_ARGS, async (page) => {
        expect(await pickedEngine(page)).toBe('server')
        await expect(page.locator(RENDERED_PICTURE)).toBeVisible({
          timeout: START_TIMEOUT,
        })
      })
    })
  })
})
