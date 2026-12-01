import { existsSync, mkdirSync, readFileSync } from 'node:fs'
import { dirname } from 'node:path'

import { expect, test } from '@playwright/test'
import type { Page, TestInfo } from '@playwright/test'
import sharp from 'sharp'

import { E2E_ORIGIN } from '../playwright.config.ts'
import { compareWithSharp } from '../src/features/render-engine/parity.ts'
import type { Pixels } from '../src/features/render-engine/renderer.ts'
import { CASES } from './cases/index.ts'
import { drawnInBrowser } from './engine-cases.ts'
import { AUTH_FILE, MANIFEST_FILE } from './global-setup.ts'
import { expectRendered, picturePixels } from './picture.ts'
import type { PicturePixels } from './picture.ts'
import type { Manifest } from './seed.ts'

const manifest: Manifest = JSON.parse(readFileSync(MANIFEST_FILE, 'utf8'))

const RENDER_TIMEOUT = 60_000
const CHANNEL_MAX = 255
const CHANNELS = 4

/**
 * Pixels as the screen shows them: colour premultiplied by alpha, so a
 * see-through pixel has no colour of its own to differ in.
 */
function asShown(pixels: PicturePixels): Pixels {
  const data = new Uint8Array(pixels.data.length)
  for (let at = 0; at < pixels.data.length; at += CHANNELS) {
    const alpha = pixels.data[at + 3] ?? 0
    for (let channel = 0; channel < 3; channel += 1) {
      const value = pixels.data[at + channel] ?? 0
      data[at + channel] = Math.round((value * alpha) / CHANNEL_MAX)
    }
    data[at + 3] = alpha
  }
  return { width: pixels.width, height: pixels.height, data }
}

async function sharpSnapshot(path: string): Promise<PicturePixels> {
  const { data, info } = await sharp(path)
    .ensureAlpha()
    .raw()
    .toBuffer({ resolveWithObject: true })
  return { width: info.width, height: info.height, data: [...data] }
}

async function writeSnapshot(
  path: string,
  pixels: PicturePixels,
): Promise<void> {
  mkdirSync(dirname(path), { recursive: true })
  await sharp(Uint8Array.from(pixels.data), {
    raw: { width: pixels.width, height: pixels.height, channels: CHANNELS },
  })
    .png()
    .toFile(path)
}

/** Opens a case's document the way a person would and gives the finished picture's own pixels; a render that fails or a step not set up fails here by name. */
async function shownPixels(page: Page, id: string): Promise<PicturePixels> {
  const documentId = manifest[id]
  if (documentId === undefined) throw new Error(`No document for ${id}.`)
  await page.goto(`/documents/${documentId}`)
  const picture = await expectRendered(page, RENDER_TIMEOUT)
  await expect(page.getByRole('alert')).toHaveCount(0)
  await expect(page.getByText('left out until it is set up')).toHaveCount(0)
  return picturePixels(picture)
}

/**
 * Compares the picture the editor shows with Sharp's snapshot of the case,
 * by the parity rule of decision 16, as the screen shows them. The snapshot
 * is written from the picture shown when it is missing or snapshots are
 * being updated; it was checked by eye.
 */
async function expectLikeSharp(
  testInfo: TestInfo,
  id: string,
  shown: PicturePixels,
): Promise<void> {
  const path = testInfo.snapshotPath(`${id}.png`)
  const update = testInfo.config.updateSnapshots
  if (update === 'all' || update === 'changed' || !existsSync(path)) {
    await writeSnapshot(path, shown)
    if (update !== 'all' && update !== 'changed') {
      throw new Error(
        `${id}.png was missing and has been written; check it by eye.`,
      )
    }
    return
  }
  const result = compareWithSharp(
    asShown(shown),
    asShown(await sharpSnapshot(path)),
  )
  if (!(result.sameSize && result.passes)) {
    const actual = testInfo.outputPath(`${id}-actual.png`)
    await writeSnapshot(actual, shown)
    await testInfo.attach(`${id}-actual`, {
      path: actual,
      contentType: 'image/png',
    })
    await testInfo.attach(`${id}-expected`, {
      path,
      contentType: 'image/png',
    })
  }
  expect(result, `${id} against Sharp's picture`).toMatchObject({
    sameSize: true,
    passes: true,
  })
}

/**
 * The picture the editor shows, for every case, against Sharp's (decision
 * 19 of the browser preview to-do). Chromium draws it on WebGPU: the server
 * draws the steps with no browser version, and the engine the rest.
 */
test.describe('the picture the editor shows', () => {
  // Opening the page and waiting for the render each get up to RENDER_TIMEOUT.
  test.describe.configure({ timeout: 2 * RENDER_TIMEOUT })
  test.skip(
    ({ browserName }) => browserName !== 'chromium',
    'Chromium runs every case',
  )

  for (const { id } of CASES) {
    test(id, async ({ page }, testInfo) => {
      await expectLikeSharp(testInfo, id, await shownPixels(page, id))
    })
  }
})

const ENGINE_CASES = CASES.filter((toolCase) => drawnInBrowser(toolCase))

/**
 * Every case the browser draws whole, on WebGL 2 as well: in Firefox, and in
 * Chromium started without WebGPU (decision 15).
 */
test.describe('the picture the editor shows on WebGL 2', () => {
  test.describe.configure({ timeout: 2 * RENDER_TIMEOUT })

  for (const { id } of ENGINE_CASES) {
    test(id, async ({ page, browserName, playwright }, testInfo) => {
      if (browserName === 'firefox') {
        await expectLikeSharp(testInfo, id, await shownPixels(page, id))
        return
      }
      const browser = await playwright.chromium.launch()
      try {
        const context = await browser.newContext({
          baseURL: E2E_ORIGIN,
          storageState: AUTH_FILE,
        })
        const webgl = await context.newPage()
        await expectLikeSharp(testInfo, id, await shownPixels(webgl, id))
        await expect(webgl.locator('[data-render-engine]')).toHaveAttribute(
          'data-render-engine',
          'webgl2',
        )
      } finally {
        await browser.close()
      }
    })
  }
})
