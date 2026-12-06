import { readFileSync } from 'node:fs'

import { expect, test } from '@playwright/test'
import type { Locator, Page } from '@playwright/test'

import { SCRATCH_ACCOUNTS } from './global-setup.ts'
import { SHOWN_PICTURE, pictureIdentity, pixelAt } from './picture.ts'
import type { Manifest } from './seed.ts'

const ACCOUNT = SCRATCH_ACCOUNTS.painting
const manifest: Manifest = JSON.parse(
  readFileSync(ACCOUNT.manifestFile, 'utf8'),
)

test.use({ storageState: ACCOUNT.authFile })
/** The tests paint the same document, so they take turns. */
test.describe.configure({ mode: 'serial' })

/** Opens the document with its steps listed, selects its pixel layer and picks the brush. */
async function brushOnPixelLayer(page: Page): Promise<void> {
  const documentId = manifest['blur-default']
  if (documentId === undefined) throw new Error('No document to open.')
  await page.goto(`/documents/${documentId}`)
  await expect(page.locator(SHOWN_PICTURE)).toBeVisible()
  const show = page.getByRole('button', { name: /^Show steps of/ }).first()
  if (await show.isVisible()) await show.click()
  await page.getByRole('button', { name: 'Pixel layer', exact: true }).click()
  await page
    .getByRole('toolbar', { name: 'Layer tools' })
    .getByRole('button', { name: 'Brush' })
    .click()
  await expect(page.locator('[data-slot="paint-overlay"]')).toBeVisible()
}

interface Share {
  x: number
  y: number
}

const ACROSS_THE_MIDDLE: Readonly<{ from: Share; to: Share }> = {
  from: { x: 0.2, y: 0.5 },
  to: { x: 0.8, y: 0.5 },
}

async function drag(
  page: Page,
  dropWithEscape: boolean,
  { from, to } = ACROSS_THE_MIDDLE,
): Promise<void> {
  const surface = page.locator('[data-slot="paint-overlay"]')
  const area = await surface.boundingBox()
  if (area === null) throw new Error('Not on screen.')
  await page.mouse.move(
    area.x + area.width * from.x,
    area.y + area.height * from.y,
  )
  await page.mouse.down()
  await page.mouse.move(
    area.x + area.width * to.x,
    area.y + area.height * to.y,
    { steps: 10 },
  )
  if (dropWithEscape) await page.keyboard.press('Escape')
  await page.mouse.up()
}

/** The RGBA of the picture shown at the given share of its width and height. */
function shownPixelAt(page: Page, x: number, y: number): Promise<number[]> {
  return pixelAt(page.locator(SHOWN_PICTURE), x, y)
}

/** Waits until the picture shown is another than `before`. */
async function expectNewPicture(
  picture: Locator,
  before: string,
): Promise<void> {
  await expect.poll(() => pictureIdentity(picture)).not.toBe(before)
}

/** Waits until the picture shown is `before` again. */
async function expectPicture(picture: Locator, before: string): Promise<void> {
  await expect.poll(() => pictureIdentity(picture)).toBe(before)
}

async function alphaAt(page: Page, x: number, y: number): Promise<number> {
  const [, , , alpha] = await shownPixelAt(page, x, y)
  return alpha ?? -1
}

test('the brush is greyed out on a step that is not a pixel layer, saying why', async ({
  page,
}) => {
  await brushOnPixelLayer(page)
  await page.getByRole('button', { name: /^Blur/ }).first().click()

  const brush = page
    .getByRole('toolbar', { name: 'Layer tools' })
    .getByRole('button', { name: 'Brush' })
  await expect(brush).toHaveAttribute('aria-disabled', 'true')
  await expect(brush).toHaveAccessibleDescription(
    'Painting is on the pixel layers only.',
  )
})

test('a stroke drawn on the canvas is saved when the pen lifts and shows in the picture; Clear painting takes it away', async ({
  page,
}) => {
  await brushOnPixelLayer(page)
  const picture = page.locator(SHOWN_PICTURE)
  const before = await pictureIdentity(picture)
  const clear = page.getByRole('button', { name: 'Clear painting' })
  await expect(clear).toBeDisabled()

  await drag(page, true)
  await expect(clear).toBeDisabled()

  await drag(page, false)
  await expect(clear).toBeEnabled()
  await expectNewPicture(picture, before)

  await clear.click()
  await expect(clear).toBeDisabled()
  await expectPicture(picture, before)
})

test("the eraser erases the layer's image, showing what is under it, and Clear painting gives the image back", async ({
  page,
}) => {
  await brushOnPixelLayer(page)
  const picture = page.locator(SHOWN_PICTURE)
  const before = await pictureIdentity(picture)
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
  await expectNewPicture(picture, before)

  expect(await alphaAt(page, 0.5, 0.5)).toBeLessThan(64)
  expect(await alphaAt(page, 0.5, 0.1)).toBe(255)
  await page.getByRole('button', { name: 'Clear painting' }).click()
  await expectPicture(picture, before)
})

test('the eyedropper takes the colour shown where the picture is clicked into the colour control', async ({
  page,
}) => {
  await brushOnPixelLayer(page)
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

test("the smudge drags the house's red into the sky beside it, and Clear painting gives the image back", async ({
  page,
}) => {
  await brushOnPixelLayer(page)
  const picture = page.locator(SHOWN_PICTURE)
  const before = await pictureIdentity(picture)
  const [skyRed = 0, skyGreen = 0] = await shownPixelAt(page, 0.42, 0.45)
  const smudge = page
    .getByRole('toolbar', { name: 'Layer tools' })
    .getByRole('button', { name: 'Smudge' })
  await smudge.click()
  await expect(smudge).toHaveAttribute('aria-pressed', 'true')
  await expect(
    page.getByRole('application', { name: 'Smudge on the layer' }),
  ).toBeVisible()
  await expect(page.getByLabel('Colour')).toHaveCount(0)
  await expect(page.getByRole('slider', { name: 'Opacity' })).toHaveCount(0)
  const strength = page.getByRole('slider', { name: 'Strength' })
  await strength.focus()
  await page.keyboard.press('End')
  await expect(strength).toHaveAttribute('aria-valuenow', '100')

  await drag(page, false, {
    from: { x: 0.25, y: 0.45 },
    to: { x: 0.55, y: 0.45 },
  })
  await expectNewPicture(picture, before)

  const [red = 0, green = 0] = await shownPixelAt(page, 0.42, 0.45)
  expect(red - skyRed).toBeGreaterThan(30)
  expect(skyGreen - green).toBeGreaterThan(20)
  await page.getByRole('button', { name: 'Clear painting' }).click()
  await expectPicture(picture, before)
})

test('the Rectangle tool fills a dragged rectangle with its colour (black at first), as one change undo takes back', async ({
  page,
}) => {
  await brushOnPixelLayer(page)
  const picture = page.locator(SHOWN_PICTURE)
  const before = await pictureIdentity(picture)
  await page
    .getByRole('toolbar', { name: 'Layer tools' })
    .getByRole('button', { name: 'Rectangle' })
    .click()
  await page.getByRole('switch', { name: 'Fill' }).click()
  const surface = page.getByRole('application', {
    name: 'Draw a shape on the layer',
  })
  const area = await surface.boundingBox()
  if (area === null) throw new Error('Not on screen.')

  await page.mouse.move(area.x + area.width * 0.3, area.y + area.height * 0.3)
  await page.mouse.down()
  await page.mouse.move(area.x + area.width * 0.7, area.y + area.height * 0.7, {
    steps: 5,
  })
  await page.mouse.up()
  await expectNewPicture(picture, before)

  await expect.poll(() => shownPixelAt(page, 0.5, 0.5)).toEqual([0, 0, 0, 255])
  expect(await shownPixelAt(page, 0.1, 0.1)).not.toEqual([0, 0, 0, 255])
  await page.getByRole('menuitem', { name: 'Edit' }).click()
  await page.getByRole('menuitem', { name: 'Undo' }).click()
  await expectPicture(picture, before)
})

test('the Gradient tool blends black to white along the drag over the whole layer, as one change undo takes back', async ({
  page,
}) => {
  await brushOnPixelLayer(page)
  const picture = page.locator(SHOWN_PICTURE)
  const before = await pictureIdentity(picture)
  await page
    .getByRole('toolbar', { name: 'Layer tools' })
    .getByRole('button', { name: 'Gradient' })
    .click()
  const surface = page.getByRole('application', {
    name: 'Draw a gradient on the layer',
  })
  const area = await surface.boundingBox()
  if (area === null) throw new Error('Not on screen.')

  await page.mouse.move(area.x + area.width * 0.1, area.y + area.height * 0.5)
  await page.mouse.down()
  await page.mouse.move(area.x + area.width * 0.9, area.y + area.height * 0.5, {
    steps: 5,
  })
  await page.mouse.up()
  await expectNewPicture(picture, before)

  await expect.poll(() => shownPixelAt(page, 0.05, 0.2)).toEqual([0, 0, 0, 255])
  expect(await shownPixelAt(page, 0.95, 0.8)).toEqual([255, 255, 255, 255])
  const [middle = -1] = await shownPixelAt(page, 0.5, 0.5)
  expect(middle).toBeGreaterThan(100)
  expect(middle).toBeLessThan(155)
  await page.getByRole('menuitem', { name: 'Edit' }).click()
  await page.getByRole('menuitem', { name: 'Undo' }).click()
  await expectPicture(picture, before)
})

test("the Paint bucket fills the area of the layer's own colour that was clicked, found by the server, as one change undo takes back", async ({
  page,
}) => {
  await brushOnPixelLayer(page)
  const picture = page.locator(SHOWN_PICTURE)
  const toolbar = page.getByRole('toolbar', { name: 'Layer tools' })
  await toolbar.getByRole('button', { name: 'Rectangle' }).click()
  await page.getByRole('switch', { name: 'Fill' }).click()
  const shapes = page.getByRole('application', {
    name: 'Draw a shape on the layer',
  })
  const area = await shapes.boundingBox()
  if (area === null) throw new Error('Not on screen.')
  const before = await pictureIdentity(picture)
  await page.mouse.move(area.x + area.width * 0.3, area.y + area.height * 0.3)
  await page.mouse.down()
  await page.mouse.move(area.x + area.width * 0.7, area.y + area.height * 0.7, {
    steps: 5,
  })
  await page.mouse.up()
  await expectNewPicture(picture, before)
  await expect.poll(() => shownPixelAt(page, 0.5, 0.5)).toEqual([0, 0, 0, 255])
  const outside = await shownPixelAt(page, 0.1, 0.1)
  const rectangle = await pictureIdentity(picture)

  await toolbar
    .getByRole('button', { name: 'Gradient' })
    .click({ button: 'right' })
  await page
    .getByRole('menu', { name: 'Gradient and paint bucket' })
    .getByRole('menuitemradio', { name: 'Paint bucket' })
    .click()
  const colour = page.getByRole('textbox', { name: 'Colour' })
  await colour.fill('#00ff00')
  await colour.press('Enter')
  await page
    .getByRole('application', { name: 'Fill an area of the layer' })
    .click({ position: { x: area.width * 0.5, y: area.height * 0.5 } })
  await expectNewPicture(picture, rectangle)

  await expect
    .poll(() => shownPixelAt(page, 0.5, 0.5))
    .toEqual([0, 255, 0, 255])
  expect(await shownPixelAt(page, 0.32, 0.32)).toEqual([0, 255, 0, 255])
  expect(await shownPixelAt(page, 0.1, 0.1)).toEqual(outside)
  await page.getByRole('menuitem', { name: 'Edit' }).click()
  await page.getByRole('menuitem', { name: 'Undo' }).click()
  await expectPicture(picture, rectangle)
  await page.getByRole('menuitem', { name: 'Edit' }).click()
  await page.getByRole('menuitem', { name: 'Undo' }).click()
  await expectPicture(picture, before)
})

test('the shape tools share one toolbar button whose menu, opened with a right-click, picks another, which the button then shows', async ({
  page,
}) => {
  await brushOnPixelLayer(page)
  const toolbar = page.getByRole('toolbar', { name: 'Layer tools' })

  await toolbar.getByRole('button', { name: 'Rectangle' }).click({
    button: 'right',
  })
  const menu = page.getByRole('menu', { name: 'Shape tools' })
  const items = menu.getByRole('menuitemradio')
  await expect(items).toHaveCount(5)
  for (const [index, name] of [
    'Rectangle',
    'Ellipse',
    'Line',
    'Polyline',
    'Curve',
  ].entries()) {
    await expect(items.nth(index)).toHaveAccessibleName(name)
    await expect(items.nth(index)).toHaveText(`${name}U`)
  }
  await menu.getByRole('menuitemradio', { name: 'Ellipse' }).click()

  await expect(menu).toBeHidden()
  const ellipse = toolbar.getByRole('button', { name: 'Ellipse' })
  await expect(ellipse).toHaveAttribute('aria-pressed', 'true')
  await expect(page.getByRole('heading', { name: 'Ellipse' })).toBeVisible()
  await expect(page.getByRole('radio', { name: 'Rectangle' })).toHaveCount(0)
})

test('the status bar under the canvas shows the canvas size, the canvas pixel under the pointer and the selected pixel layer’s placement', async ({
  page,
}) => {
  await brushOnPixelLayer(page)
  const bar = page.getByRole('group', { name: 'Canvas status' })
  const value = (label: string) =>
    bar.locator('dt', { hasText: label }).locator('xpath=following-sibling::dd')
  await expect(value('Canvas')).toHaveText(/^\d+ × \d+ px$/)
  await expect(value('Placement')).toHaveText(
    /^x −?\d+, y −?\d+ · \d+% · −?\d+°$/,
  )
  await expect(value('Cursor')).toHaveText('—')

  const surface = page.locator('[data-slot="paint-overlay"]')
  const area = await surface.boundingBox()
  if (area === null) throw new Error('Not on screen.')
  await page.mouse.move(area.x + area.width * 0.5, area.y + area.height * 0.5)

  await expect(value('Cursor')).toHaveText(/^\d+, \d+$/)
  await expect(value('Layer')).toHaveText(/^−?\d+\.\d, −?\d+\.\d$/)
})
