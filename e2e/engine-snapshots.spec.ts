import { expect, test } from '@playwright/test'

import { E2E_ORIGIN } from '../playwright.config.ts'
import { CHROMIUM_WEBGL2_ONLY_ARGS } from '../src/features/render-engine/testing/browser-launch.ts'
import { CASES } from './cases/index.ts'
import { drawnInBrowser } from './engine-cases.ts'
import { AUTH_FILE } from './global-setup.ts'
import {
  RENDER_TIMEOUT,
  expectLikeSharp,
  shownPixels,
} from './sharp-snapshots.ts'

const ENGINE_CASES = CASES.filter((toolCase) => drawnInBrowser(toolCase))

/**
 * Every case the browser draws whole, on WebGL 2 as well: in Firefox, and in
 * Chromium started with WebGL 2 only (decision 15).
 */
test.describe('the picture the editor shows on WebGL 2', () => {
  test.describe.configure({ timeout: 2 * RENDER_TIMEOUT })

  for (const { id } of ENGINE_CASES) {
    test(id, async ({ page, browserName, playwright }, testInfo) => {
      if (browserName === 'firefox') {
        await expectLikeSharp(testInfo, id, await shownPixels(page, id))
        return
      }
      const browser = await playwright.chromium.launch({
        args: [...CHROMIUM_WEBGL2_ONLY_ARGS],
      })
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
