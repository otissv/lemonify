import { readFileSync } from 'node:fs'

import { expect, test } from '@playwright/test'
import type { Locator } from '@playwright/test'

import { SCRATCH_ACCOUNTS } from './global-setup.ts'
import type { Manifest } from './seed.ts'
import { SHOWN_PICTURE } from './picture.ts'

const ACCOUNT = SCRATCH_ACCOUNTS.layerTools
const manifest: Manifest = JSON.parse(
  readFileSync(ACCOUNT.manifestFile, 'utf8'),
)
const SOURCE_NAME = 'blur-default'

test.use({ storageState: ACCOUNT.authFile })

async function box(
  locator: Locator,
): Promise<{ x: number; y: number; width: number; height: number }> {
  const found = await locator.boundingBox()
  if (found === null) throw new Error('Not on screen.')
  return found
}

test('the layer toolbar sits between the canvas and the sidebar, and stays when the sidebar is hidden', async ({
  page,
}) => {
  const documentId = manifest[SOURCE_NAME]
  if (documentId === undefined) throw new Error('No document to open.')
  await page.goto(`/documents/${documentId}`)
  await expect(page.locator(SHOWN_PICTURE)).toBeVisible()
  const toolbar = page.getByRole('toolbar', { name: 'Layer tools' })
  const canvas = page.locator('[data-slot="tools-panel-bounds"]')
  const sidebar = page.locator('[data-slot="sidebar-container"]')

  const shown = await box(toolbar)
  expect((await box(canvas)).x + (await box(canvas)).width).toBeCloseTo(
    shown.x,
    0,
  )
  expect(shown.x + shown.width).toBeCloseTo((await box(sidebar)).x, 0)
  await expect(page.getByRole('tab', { name: 'Tool options' })).toBeDisabled()

  const hide = toolbar.getByRole('button').first()
  await expect(hide).toHaveAccessibleName('Hide sidebar')
  await hide.click()
  await expect(sidebar).not.toBeInViewport()

  const alone = await box(toolbar)
  const viewport = page.viewportSize()
  if (viewport === null) throw new Error('No viewport.')
  expect(alone.x + alone.width).toBeCloseTo(viewport.width, 0)
  await expect(toolbar).toBeVisible()

  await toolbar.getByRole('button', { name: 'Show sidebar' }).click()
  await expect(sidebar).toBeInViewport()
})

test('dragging the sidebar edge resizes it, the toolbar follows, and the width is kept after a reload', async ({
  page,
}) => {
  const documentId = manifest[SOURCE_NAME]
  if (documentId === undefined) throw new Error('No document to open.')
  await page.goto(`/documents/${documentId}`)
  await expect(page.locator(SHOWN_PICTURE)).toBeVisible()
  const sidebar = page.locator('[data-slot="sidebar-container"]')
  const toolbar = page.getByRole('toolbar', { name: 'Layer tools' })
  const edge = await box(
    page.getByRole('separator', { name: 'Resize sidebar' }),
  )
  const before = await box(sidebar)

  await page.mouse.move(edge.x + edge.width / 2, 300)
  await page.mouse.down()
  await page.mouse.move(edge.x - 100, 300, { steps: 5 })
  await page.mouse.up()

  await expect(sidebar).toBeInViewport()
  const after = await box(sidebar)
  expect(after.width).toBeCloseTo(before.width + 100 + edge.width / 2, -1)
  const bar = await box(toolbar)
  expect(bar.x + bar.width).toBeCloseTo(after.x, 0)

  await page.reload()
  await expect(page.locator(SHOWN_PICTURE)).toBeVisible()
  await expect
    .poll(async () => Math.round((await box(sidebar)).width))
    .toBe(Math.round(after.width))
})
