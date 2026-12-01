import { test } from '@playwright/test'

import { CASES } from './cases/index.ts'
import {
  RENDER_TIMEOUT,
  expectLikeSharp,
  shownPixels,
} from './sharp-snapshots.ts'

/**
 * The picture the editor shows, for every case, against Sharp's (decision
 * 19 of the browser preview to-do). Chromium draws it on WebGPU: the server
 * draws the steps with no browser version, and the engine the rest.
 */
test.describe('the picture the editor shows', () => {
  // Opening the page and waiting for the render each get up to RENDER_TIMEOUT.
  test.describe.configure({ timeout: 2 * RENDER_TIMEOUT })

  for (const { id } of CASES) {
    test(id, async ({ page }, testInfo) => {
      await expectLikeSharp(testInfo, id, await shownPixels(page, id))
    })
  }
})
