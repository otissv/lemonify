import { readFileSync } from 'node:fs'

import { expect, test } from '@playwright/test'
import type { Page } from '@playwright/test'

import { SCRATCH_ACCOUNTS } from './global-setup.ts'
import type { Manifest } from './seed.ts'

const ACCOUNT = SCRATCH_ACCOUNTS.painting
const manifest: Manifest = JSON.parse(
  readFileSync(ACCOUNT.manifestFile, 'utf8'),
)

test.use({ storageState: ACCOUNT.authFile })
/** The tests paint the same document, so they take turns. */
test.describe.configure({ mode: 'serial' })

/** Opens the document with its steps listed, selects its image layer and picks the brush. */
async function brushOnImageLayer(page: Page): Promise<void> {
  const documentId = manifest['blur-default']
  if (documentId === undefined) throw new Error('No document to open.')
  await page.goto(`/documents/${documentId}`)
  await expect(page.locator('[data-slot="canvas"] img')).toBeVisible()
  const show = page.getByRole('button', { name: /^Show steps of/ }).first()
  if (await show.isVisible()) await show.click()
  await page.getByRole('button', { name: 'Image layer', exact: true }).click()
  await page
    .getByRole('toolbar', { name: 'Layer tools' })
    .getByRole('button', { name: 'Brush' })
    .click()
  await expect(page.locator('[data-slot="paint-overlay"]')).toBeVisible()
}

async function drag(page: Page, dropWithEscape: boolean): Promise<void> {
  const surface = page.locator('[data-slot="paint-overlay"]')
  const area = await surface.boundingBox()
  if (area === null) throw new Error('Not on screen.')
  await page.mouse.move(area.x + area.width * 0.2, area.y + area.height * 0.5)
  await page.mouse.down()
  await page.mouse.move(area.x + area.width * 0.8, area.y + area.height * 0.5, {
    steps: 10,
  })
  if (dropWithEscape) await page.keyboard.press('Escape')
  await page.mouse.up()
}

/** The alpha of the picture shown at the given share of its width and height. */
async function alphaAt(page: Page, x: number, y: number): Promise<number> {
  return page.locator('[data-slot="canvas"] img').evaluate(
    async (image: HTMLImageElement, share: { x: number; y: number }) => {
      await image.decode()
      const canvas = document.createElement('canvas')
      canvas.width = image.naturalWidth
      canvas.height = image.naturalHeight
      const context = canvas.getContext('2d')
      if (context === null) throw new Error('No 2D context.')
      context.drawImage(image, 0, 0)
      const pixel = context.getImageData(
        Math.floor(share.x * canvas.width),
        Math.floor(share.y * canvas.height),
        1,
        1,
      ).data
      return pixel[3] ?? -1
    },
    { x, y },
  )
}

test('the brush is greyed out on a step that is not an image layer, saying why', async ({
  page,
}) => {
  await brushOnImageLayer(page)
  await page.getByRole('button', { name: /^Blur/ }).first().click()

  const brush = page
    .getByRole('toolbar', { name: 'Layer tools' })
    .getByRole('button', { name: 'Brush' })
  await expect(brush).toHaveAttribute('aria-disabled', 'true')
  await expect(brush).toHaveAccessibleDescription(
    'Painting is on the image layers only.',
  )
})

test('a stroke drawn on the canvas is saved when the pen lifts and shows in the picture; Clear painting takes it away', async ({
  page,
}) => {
  await brushOnImageLayer(page)
  const picture = page.locator('[data-slot="canvas"] img')
  const before = await picture.getAttribute('src')
  const clear = page.getByRole('button', { name: 'Clear painting' })
  await expect(clear).toBeDisabled()

  await drag(page, true)
  await expect(clear).toBeDisabled()

  await drag(page, false)
  await expect(clear).toBeEnabled()
  await expect(picture).not.toHaveAttribute('src', before ?? '')

  await clear.click()
  await expect(clear).toBeDisabled()
  await expect(picture).toHaveAttribute('src', before ?? '')
})

test("the eraser erases the layer's image, showing what is under it, and Clear painting gives the image back", async ({
  page,
}) => {
  await brushOnImageLayer(page)
  const picture = page.locator('[data-slot="canvas"] img')
  const before = await picture.getAttribute('src')
  expect(await alphaAt(page, 0.5, 0.5)).toBe(255)
  const eraser = page
    .getByRole('toolbar', { name: 'Layer tools' })
    .getByRole('button', { name: 'Eraser' })
  await eraser.click()
  await expect(eraser).toHaveAttribute('aria-pressed', 'true')
  await expect(
    page.getByRole('application', { name: 'Erase on the layer' }),
  ).toBeVisible()
  await expect(page.getByLabel('Colour')).toHaveCount(0)

  await drag(page, false)
  await expect(picture).not.toHaveAttribute('src', before ?? '')

  expect(await alphaAt(page, 0.5, 0.5)).toBeLessThan(64)
  expect(await alphaAt(page, 0.5, 0.1)).toBe(255)
  await page.getByRole('button', { name: 'Clear painting' }).click()
  await expect(picture).toHaveAttribute('src', before ?? '')
})

test('the eyedropper takes the colour shown where the picture is clicked into the colour control', async ({
  page,
}) => {
  await brushOnImageLayer(page)
  const text = page.getByRole('textbox', { name: 'Colour' })
  await text.fill('rgb 1, 2, 3')
  await expect(text).toHaveValue('rgb 1, 2, 3')

  await page
    .getByRole('button', { name: 'Pick a colour from the picture' })
    .click()
  const surface = page.getByRole('application', {
    name: 'Pick a colour from the picture',
  })
  const area = await surface.boundingBox()
  if (area === null) throw new Error('Not on screen.')
  await page.mouse.click(area.x + area.width * 0.5, area.y + area.height * 0.5)

  await expect(surface).toBeHidden()
  await expect(text).toHaveValue(/^#[0-9a-f]{6}$/)
  await expect(text).not.toHaveValue('#010203')
})
