import { expect, test } from '@playwright/test'
import type { Page } from '@playwright/test'

import {
  ENGINE_THUMBNAIL,
  SERVER_THEN_BROWSER,
  SERVER_THUMBNAIL,
  START_TIMEOUT,
  openDocument,
  pickedEngine,
  showSteps,
  thumbnailSources,
  thumbnailsLoaded,
} from './engine-page.ts'
import { SCRATCH_ACCOUNTS } from './global-setup.ts'
import {
  addTool,
  diagram,
  newWorkflow,
  selectNode,
  sidePanel,
  uniqueName,
} from './workflow-page.ts'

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
