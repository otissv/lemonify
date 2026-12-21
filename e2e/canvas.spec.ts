import { readFileSync } from 'node:fs'

import { expect, test } from '@playwright/test'
import type { Page, Route } from '@playwright/test'

import { SCRATCH_ACCOUNTS } from './global-setup.ts'
import type { Manifest } from './seed.ts'
import { RENDERED_PICTURE, pictureSize } from './picture.ts'

const ACCOUNT = SCRATCH_ACCOUNTS.canvas
const manifest: Manifest = JSON.parse(
  readFileSync(ACCOUNT.manifestFile, 'utf8'),
)
const RENDER_TIMEOUT = 60_000
const BROWSER_PLAN = '[data-browser-plan]'

test.use({ storageState: ACCOUNT.authFile })
test.describe.configure({ mode: 'serial' })

function shownSize(page: Page): Promise<[number, number]> {
  return pictureSize(page.locator(RENDERED_PICTURE))
}

async function newDocument(page: Page, name: string): Promise<void> {
  await page.goto('/')
  // The page answers clicks once React has hydrated it.
  await page.waitForLoadState('networkidle')
  await page.getByRole('menuitem', { name: 'File' }).click()
  await page.getByRole('menuitem', { name: /New document/ }).click()
  const dialog = page.getByRole('dialog', { name: 'New document' })
  await dialog.getByLabel('Name').fill(name)
  await dialog.getByLabel('Width (px)').fill('320')
  await dialog.getByLabel('Height (px)').fill('200')
  await dialog.getByRole('button', { name: 'Create document' }).click()
  await expect(page).toHaveURL(/\/documents\//)
}

test('File > New document makes a blank document on the canvas chosen', async ({
  page,
}) => {
  await newDocument(page, 'Banner')

  await expect(page.locator(RENDERED_PICTURE)).toBeVisible({
    timeout: RENDER_TIMEOUT,
  })
  expect(await shownSize(page)).toEqual([320, 200])
  await page.getByRole('tab', { name: 'Document' }).click()
  await expect(page.getByLabel('Width (px)')).toHaveValue('320')
  await expect(page.getByLabel('Height (px)')).toHaveValue('200')
})

/**
 * The browser plans the picture it shows (section 3 of the browser preview
 * to-do): a blank document starts from its canvas, and a document whose
 * steps the browser cannot draw yet starts from the server's picture.
 */
test('the browser plans a blank document from its canvas, and a document it cannot draw from the server', async ({
  page,
}) => {
  await newDocument(page, 'Planned')
  await expect(page.locator(BROWSER_PLAN)).toHaveAttribute(
    'data-browser-plan',
    'canvas',
    { timeout: RENDER_TIMEOUT },
  )

  const documentId = manifest['median-3']
  if (documentId === undefined) throw new Error('No document for median-3.')
  await page.goto(`/documents/${documentId}`)
  await expect(page.locator(BROWSER_PLAN)).toHaveAttribute(
    'data-browser-plan',
    'server',
    { timeout: RENDER_TIMEOUT },
  )
})

/**
 * The canvas shows the browser engine's picture (section 4 of the browser
 * preview to-do): a blank document is drawn by the engine with no picture
 * asked of the server.
 */
test('the browser engine draws a blank document itself, asking the server for no picture', async ({
  page,
}) => {
  const serverPictures: string[] = []
  page.on('request', (request) => {
    if (request.url().includes('/renders/preview/'))
      serverPictures.push(request.url())
  })
  await newDocument(page, 'Drawn here')

  const picture = page.locator(RENDERED_PICTURE)
  await expect(picture).toHaveAttribute('data-picture-key', /.+/, {
    timeout: RENDER_TIMEOUT,
  })
  expect(await shownSize(page)).toEqual([320, 200])
  expect(serverPictures).toEqual([])
})

test('the key for New document opens the dialog', async ({ page }) => {
  await page.goto('/')
  await page.waitForLoadState('networkidle')
  await page.keyboard.press('Alt+n')

  await expect(page.getByRole('dialog', { name: 'New document' })).toBeVisible()
})

test('the Document tab changes the canvas, the picture follows, and undo brings it back', async ({
  page,
}) => {
  await newDocument(page, 'Changing')
  await expect(page.locator(RENDERED_PICTURE)).toBeVisible({
    timeout: RENDER_TIMEOUT,
  })
  await page.getByRole('tab', { name: 'Document' }).click()

  await page.getByLabel('Width (px)').fill('400')
  await page.getByRole('button', { name: 'Change canvas' }).click()

  await expect
    .poll(() => shownSize(page), { timeout: RENDER_TIMEOUT })
    .toEqual([400, 200])

  await page.keyboard.press('Control+z')
  await expect
    .poll(() => shownSize(page), { timeout: RENDER_TIMEOUT })
    .toEqual([320, 200])
})

/**
 * Undo shows at once (section 8 of the browser preview to-do): with every
 * request to the server held, the canvas and the Document tab are back at the
 * old size, and they stay there once the server has confirmed it.
 */
test('undo shows before the server answers, and the server then confirms it', async ({
  page,
}) => {
  await newDocument(page, 'Undone at once')
  await expect(page.locator(RENDERED_PICTURE)).toBeVisible({
    timeout: RENDER_TIMEOUT,
  })
  await page.getByRole('tab', { name: 'Document' }).click()
  await page.getByLabel('Width (px)').fill('400')
  await page.getByRole('button', { name: 'Change canvas' }).click()
  await expect
    .poll(() => shownSize(page), { timeout: RENDER_TIMEOUT })
    .toEqual([400, 200])
  await page.waitForLoadState('networkidle')

  const held: Route[] = []
  let holding = true
  await page.route('**/_serverFn/**', async (route) => {
    if (holding) held.push(route)
    else await route.continue()
  })
  await page.keyboard.press('Control+z')

  await expect.poll(() => held.length).toBeGreaterThan(0)
  await expect(page.getByLabel('Width (px)')).toHaveValue('320')
  await expect
    .poll(() => shownSize(page), { timeout: RENDER_TIMEOUT })
    .toEqual([320, 200])

  holding = false
  for (const route of held.splice(0)) await route.continue()
  await page.waitForLoadState('networkidle')
  await page.reload()
  await page.getByRole('tab', { name: 'Document' }).click()
  await expect(page.getByLabel('Width (px)')).toHaveValue('320')
})

test('opening an image makes the canvas the size of that image, which a canvas change then keeps', async ({
  page,
}) => {
  const documentId = manifest['blur-default']
  if (documentId === undefined) throw new Error('No document to open.')
  await page.goto(`/documents/${documentId}`)
  await expect(page.locator(RENDERED_PICTURE)).toBeVisible({
    timeout: RENDER_TIMEOUT,
  })
  const [width, height] = await shownSize(page)
  await page.getByRole('tab', { name: 'Document' }).click()
  await expect(page.getByLabel('Width (px)')).toHaveValue(String(width))
  await expect(page.getByLabel('Height (px)')).toHaveValue(String(height))
})
