import { readFileSync } from 'node:fs'

import { expect, test } from '@playwright/test'
import type { Page, PlaywrightWorkerArgs } from '@playwright/test'

import { E2E_ORIGIN } from '../playwright.config.ts'
import { CHROMIUM_NO_GPU_ARGS } from '../src/features/render-engine/testing/browser-launch.ts'
import { AUTH_FILE, MANIFEST_FILE, SCRATCH_ACCOUNTS } from './global-setup.ts'
import type { Manifest } from './seed.ts'
import {
  addTool,
  diagram,
  newWorkflow,
  selectNode,
  sidePanel,
  uniqueName,
} from './workflow-page.ts'

const manifest: Manifest = JSON.parse(readFileSync(MANIFEST_FILE, 'utf8'))

const ENGINE = '[data-render-engine]'
const RENDERED_PICTURE = '[data-slot="canvas"] img[src*="/renders/preview/"]'
const START_TIMEOUT = 30_000

/** A step the browser has no version of (median) under one it draws (flip), on the scene's pixel layer. */
const SERVER_THEN_BROWSER = 'median-then-flip'
const SERVER_THUMBNAIL = /\/renders\/thumbnail\//
const ENGINE_THUMBNAIL = /^blob:/

async function openDocument(page: Page, id = 'blur-default'): Promise<void> {
  const documentId = manifest[id]
  if (documentId === undefined) throw new Error(`No document for ${id}.`)
  await page.goto(`/documents/${documentId}`)
}

/** Opens the document's step list in the sidebar. */
async function showSteps(page: Page, name: string): Promise<void> {
  await page.getByRole('button', { name: `Show steps of ${name}` }).click()
}

/** The address of each small picture in the document's step list, the last step first, as the list shows them. */
async function thumbnailSources(page: Page, name: string): Promise<string[]> {
  const pictures = page
    .getByRole('list', { name: `Steps of ${name}`, exact: true })
    .locator('[data-slot="step-thumbnail"]')
  const sources: string[] = []
  for (const picture of await pictures.all()) {
    sources.push((await picture.getAttribute('src')) ?? '')
  }
  return sources
}

/** Whether every small picture in the step list has loaded with pixels. */
async function thumbnailsLoaded(page: Page, name: string): Promise<boolean> {
  return page
    .getByRole('list', { name: `Steps of ${name}`, exact: true })
    .locator('[data-slot="step-thumbnail"]')
    .evaluateAll((images) =>
      images.every(
        (image) =>
          image instanceof HTMLImageElement &&
          image.complete &&
          image.naturalWidth > 0,
      ),
    )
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
  id?: string,
): Promise<void> {
  const browser = await playwright.chromium.launch({ args: [...args] })
  try {
    const context = await browser.newContext({
      baseURL: E2E_ORIGIN,
      storageState: AUTH_FILE,
    })
    const page = await context.newPage()
    await openDocument(page, id)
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

/**
 * Each step's small picture in the step list comes from the engine as the
 * canvas is drawn, at 96 px, and a step with no browser version keeps the
 * server's, which the engine draws the steps after it on (decisions 12 and
 * 36). With no engine, every small picture is the server's.
 */
test.describe('the small pictures of the steps', () => {
  test('are drawn by the engine, but for a step with no browser version', async ({
    page,
  }) => {
    await openDocument(page, SERVER_THEN_BROWSER)
    expect(await pickedEngine(page)).not.toBe('server')
    await showSteps(page, SERVER_THEN_BROWSER)

    await expect
      .poll(() => thumbnailSources(page, SERVER_THEN_BROWSER), {
        timeout: START_TIMEOUT,
      })
      .toEqual([
        expect.stringMatching(ENGINE_THUMBNAIL),
        expect.stringMatching(SERVER_THUMBNAIL),
        expect.stringMatching(ENGINE_THUMBNAIL),
      ])
    await expect
      .poll(() => thumbnailsLoaded(page, SERVER_THEN_BROWSER))
      .toBe(true)
  })

  test.describe('in Chromium with no GPU at all', () => {
    test.skip(({ browserName }) => browserName !== 'chromium', 'Chromium flags')

    test('are all the server’s', async ({ playwright }) => {
      // A browser of its own starts first, then the wait for the server's pictures.
      test.setTimeout(START_TIMEOUT * 2)
      await engineInChromium(
        playwright,
        CHROMIUM_NO_GPU_ARGS,
        async (page) => {
          expect(await pickedEngine(page)).toBe('server')
          await showSteps(page, SERVER_THEN_BROWSER)
          await expect
            .poll(() => thumbnailSources(page, SERVER_THEN_BROWSER), {
              timeout: START_TIMEOUT,
            })
            .toEqual([
              expect.stringMatching(SERVER_THUMBNAIL),
              expect.stringMatching(SERVER_THUMBNAIL),
              expect.stringMatching(SERVER_THUMBNAIL),
            ])
        },
        SERVER_THEN_BROWSER,
      )
    })
  })
})

const WORKFLOW_SERVER_THUMBNAIL = /\/renders\/workflow-node\//

/** The address of each diagram node's small picture, by the node's label. */
async function nodeThumbnails(page: Page): Promise<Record<string, string>> {
  return diagram(page)
    .locator('[data-slot="workflow-step-thumbnail"]')
    .evaluateAll((pictures) => {
      const sources: Record<string, string> = {}
      for (const picture of pictures) {
        const label = picture
          .closest('[role="group"]')
          ?.querySelector('span[title]')
          ?.getAttribute('title')
        if (label) sources[label] = picture.getAttribute('src') ?? ''
      }
      return sources
    })
}

/**
 * A workflow's diagram pictures come from the engine as the document canvas
 * does (decisions 3 and 37): each node's small picture and the large picture
 * of the node selected, but for a step with no browser version, whose
 * picture the server makes and keeps as tiles for the engine to draw the
 * nodes after it on.
 */
test.describe('the pictures of a workflow diagram', () => {
  test.use({ storageState: SCRATCH_ACCOUNTS.workflowDiagram.authFile })

  test('are drawn by the engine, but for a step with no browser version', async ({
    page,
  }, testInfo) => {
    await newWorkflow(page, uniqueName(testInfo, 'Engine pictures'))
    expect(await pickedEngine(page)).not.toBe('server')
    await addTool(page, 'Filters', 'Median')
    await addTool(page, 'Geometry', 'Flip')

    await expect
      .poll(() => nodeThumbnails(page), { timeout: START_TIMEOUT })
      .toMatchObject({
        Canvas: expect.stringMatching(ENGINE_THUMBNAIL),
        Median: expect.stringMatching(WORKFLOW_SERVER_THUMBNAIL),
        Flip: expect.stringMatching(ENGINE_THUMBNAIL),
        Output: expect.stringMatching(ENGINE_THUMBNAIL),
      })

    await selectNode(page, 'Flip')
    await expect(
      sidePanel(page).locator(
        '[data-slot="workflow-node-preview"] [data-picture-key]',
      ),
    ).toBeVisible({ timeout: START_TIMEOUT })
  })
})
