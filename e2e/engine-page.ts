import { readFileSync } from 'node:fs'

import { expect } from '@playwright/test'
import type { Page, PlaywrightWorkerArgs } from '@playwright/test'

import { E2E_ORIGIN } from '../playwright.config.ts'
import { AUTH_FILE, MANIFEST_FILE } from './global-setup.ts'
import type { Manifest } from './seed.ts'

const manifest: Manifest = JSON.parse(readFileSync(MANIFEST_FILE, 'utf8'))

export const ENGINE = '[data-render-engine]'
export const RENDERED_PICTURE =
  '[data-slot="canvas"] img[src*="/renders/preview/"]'
export const START_TIMEOUT = 30_000

/** A step the browser has no version of (median) under one it draws (flip), on the scene's pixel layer. */
export const SERVER_THEN_BROWSER = 'median-then-flip'
export const SERVER_THUMBNAIL = /\/renders\/thumbnail\//
export const ENGINE_THUMBNAIL = /^blob:/

export async function openDocument(
  page: Page,
  id = 'blur-default',
): Promise<void> {
  const documentId = manifest[id]
  if (documentId === undefined) throw new Error(`No document for ${id}.`)
  await page.goto(`/documents/${documentId}`)
}

/** Opens the document's step list in the sidebar. */
export async function showSteps(page: Page, name: string): Promise<void> {
  await page.getByRole('button', { name: `Show steps of ${name}` }).click()
}

/** The address of each small picture in the document's step list, the last step first, as the list shows them. */
export async function thumbnailSources(
  page: Page,
  name: string,
): Promise<string[]> {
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
export async function thumbnailsLoaded(
  page: Page,
  name: string,
): Promise<boolean> {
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
export async function pickedEngine(page: Page): Promise<string | null> {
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
export async function engineInChromium(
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
