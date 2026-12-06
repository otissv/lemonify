import { expect, test } from '@playwright/test'

import { CHROMIUM_NO_GPU_ARGS } from '../src/features/render-engine/testing/browser-launch.ts'
import {
  RENDERED_PICTURE,
  SERVER_THEN_BROWSER,
  SERVER_THUMBNAIL,
  START_TIMEOUT,
  engineInChromium,
  pickedEngine,
  showSteps,
  thumbnailSources,
} from './engine-page.ts'

/**
 * What the editor falls back to when the browser engine cannot start
 * (decisions 1 and 13 of the browser preview to-do). Each test starts a
 * Chromium of its own with WebGPU or the GPU switched off, so this spec runs
 * in the Chromium project only.
 */
test.describe('the engine the editor picks in Chromium', () => {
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

test.describe('the small pictures of the steps in Chromium with no GPU at all', () => {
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
