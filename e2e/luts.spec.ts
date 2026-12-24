import { readFileSync } from 'node:fs'
import { writeFile } from 'node:fs/promises'

import { expect, test } from '@playwright/test'
import type { Locator, Page } from '@playwright/test'
import { z } from 'zod'

import { cliResult, images } from './cli.ts'
import { E2E_STORE } from './database.ts'
import { SCRATCH_ACCOUNTS } from './global-setup.ts'
import { cubeFile } from './lut-files.ts'
import { expectRendered, pictureIdentity, pixelAt } from './picture.ts'
import type { Manifest } from './seed.ts'
import { menu } from './workflow-page.ts'

/**
 * LUTs on the website and from the command line: a LUT imported into the
 * library, applied to a document by a LUT step, and the document's colour
 * steps exported as a LUT (docs/lut-todo.md).
 */
const ACCOUNT = SCRATCH_ACCOUNTS.luts
const USER = ['--user', ACCOUNT.user.name]
const RENDER_TIMEOUT = 60_000
/** How far a channel of the drawn picture may be from the colour the LUT asks for. */
const TOLERANCE = 3

test.use({ storageState: ACCOUNT.authFile })
test.describe.configure({ mode: 'serial', timeout: 120_000 })

const LutsResult = z.object({
  luts: z.array(z.object({ id: z.string(), name: z.string() })),
})
const ImportResult = z.object({ lut: z.object({ id: z.string() }) })
const DeleteOutcome = z.object({
  result: z.object({
    deleted: z.number(),
    refusals: z.array(z.object({ id: z.string(), because: z.string() })),
  }),
})
const ExportResult = z.object({
  path: z.string(),
  lut: z.object({ id: z.string() }),
  leftOut: z.array(z.object({ name: z.string(), reason: z.string() })),
})

function documentId(): string {
  const manifest: Manifest = JSON.parse(
    readFileSync(ACCOUNT.manifestFile, 'utf8'),
  )
  const id = manifest['blur-default']
  if (id === undefined) throw new Error('No document to open.')
  return id
}

function details(page: Page): Locator {
  return page.getByRole('region', { name: 'LUT properties' })
}

async function lutNamed(name: string): Promise<string | undefined> {
  const { luts } = await cliResult(
    E2E_STORE,
    ['lut', 'list', ...USER],
    LutsResult,
  )
  return luts.find((lut) => lut.name === name)?.id
}

async function colourAt(page: Page): Promise<number[]> {
  const picture = await expectRendered(page, RENDER_TIMEOUT)
  return pixelAt(picture, 0.5, 0.5)
}

test('has its own page, reached from the home page and Alt+Shift+L', async ({
  page,
}) => {
  await page.goto('/')
  await page.waitForLoadState('networkidle')
  await page.getByRole('link', { name: 'LUTs' }).click()
  await expect(page).toHaveURL(/\/luts$/)
  await expect(page.getByRole('toolbar', { name: 'LUT actions' })).toBeVisible()

  await page.goto('/')
  await page.waitForLoadState('networkidle')
  await page.keyboard.press('Alt+Shift+KeyL')
  await expect(page).toHaveURL(/\/luts$/)
  await expect(page.getByRole('main').getByRole('tab')).toHaveCount(0)
})

test('imports a LUT, which the command line then lists', async ({
  page,
}, testInfo) => {
  const file = testInfo.outputPath('invert.cube')
  await writeFile(
    file,
    cubeFile(2, (value) => 1 - value),
  )
  await page.goto('/luts')
  await page.waitForLoadState('networkidle')

  await page.getByLabel('Import LUTs… file').setInputFiles(file)

  await expect(
    page.getByRole('button', { name: 'Select invert' }),
  ).toBeVisible()
  expect(await lutNamed('invert')).toBeDefined()

  await page.getByLabel('Import LUTs… file').setInputFiles(file)
  await expect(
    page.getByText('invert.cube: Already in your library'),
  ).toBeVisible()
  const again = await cliResult(
    E2E_STORE,
    ['lut', 'import', file, ...USER],
    z.object({ added: z.boolean() }),
  )
  expect(again.added).toBe(false)
})

test('applies the LUT to a document with a LUT step added from Edit', async ({
  page,
}) => {
  await page.goto(`/documents/${documentId()}`)
  const picture = await expectRendered(page, RENDER_TIMEOUT)
  const before = await pixelAt(picture, 0.5, 0.5)
  const shown = await pictureIdentity(picture)

  await menu(page, 'Edit', 'Add LUT')
  await page
    .getByRole('tabpanel', { name: 'Options' })
    .getByRole('combobox', { name: 'LUT', exact: true })
    .click()
  await page.getByRole('option', { name: 'invert' }).click()

  await expect
    .poll(async () => pictureIdentity(picture), { timeout: RENDER_TIMEOUT })
    .not.toBe(shown)
  await expect
    .poll(
      async () => {
        const after = await colourAt(page)
        const off = [0, 1, 2].map((channel) =>
          Math.abs((after[channel] ?? 0) - (255 - (before[channel] ?? 0))),
        )
        return Math.max(...off)
      },
      { timeout: RENDER_TIMEOUT },
    )
    .toBeLessThanOrEqual(TOLERANCE)
})

test('keeps a LUT a document uses, on both front doors', async ({ page }) => {
  const id = await lutNamed('invert')
  if (id === undefined) throw new Error('The LUT was not imported.')

  const refused = await images(E2E_STORE, ['lut', 'delete', id, ...USER])
  expect(refused.code).toBe(4)
  expect(DeleteOutcome.parse(refused.json).result).toEqual({
    deleted: 0,
    refusals: [{ id, because: 'lut_in_use' }],
  })

  await page.goto('/luts')
  await page.waitForLoadState('networkidle')
  await page.getByRole('button', { name: 'Select invert' }).click()
  await expect(
    details(page).getByRole('list', { name: 'Used by' }),
  ).toBeVisible()
  await expect(
    details(page).getByRole('button', { name: 'Delete' }),
  ).toBeDisabled()
})

test('exports the colour steps as a LUT, on both front doors', async ({
  page,
}, testInfo) => {
  await page.goto(`/documents/${documentId()}`)
  await expectRendered(page, RENDER_TIMEOUT)
  await menu(page, 'View', 'Export')

  const download = page.waitForEvent('download')
  await page.getByRole('button', { name: 'Export LUT' }).click()
  const saved = testInfo.outputPath('exported.cube')
  await (await download).saveAs(saved)
  expect(readFileSync(saved, 'utf8')).toContain('LUT_3D_SIZE 33')
  await expect(page.getByText(/^Saved to your library as/)).toBeVisible()
  await expect(page.getByText('Left out of the LUT:')).toBeVisible()

  const exported = await cliResult(
    E2E_STORE,
    [
      'lut',
      'export',
      documentId(),
      '--grid',
      '17',
      '--out',
      testInfo.outputPath('cli.cube'),
      ...USER,
    ],
    ExportResult,
  )
  expect(readFileSync(exported.path, 'utf8')).toContain('LUT_3D_SIZE 17')
  expect(exported.leftOut.map(({ name }) => name)).toContain('Blur')
})

test('offers the standard LUTs, which cannot be deleted', async ({ page }) => {
  const { luts } = await cliResult(
    E2E_STORE,
    ['lut', 'list', '--category', 'cinematic', ...USER],
    LutsResult,
  )
  const [first] = luts
  if (first === undefined) throw new Error('No standard LUT.')
  const refused = await images(E2E_STORE, ['lut', 'delete', first.id, ...USER])
  expect(refused.code).toBe(4)

  await page.goto('/luts')
  await page.waitForLoadState('networkidle')
  const collections = page.getByRole('navigation', { name: 'LUT collections' })
  await collections.getByRole('button', { name: 'Cinematic' }).click()
  await expect(
    collections.getByRole('button', { name: 'All' }),
  ).toHaveAttribute('aria-current', 'true')
  await page.getByRole('button', { name: `Select ${first.name}` }).click()

  await expect(details(page).getByText('Standard LUT')).toBeVisible()
  await expect(details(page).getByText('Subcategory')).toBeVisible()
  await expect(
    details(page).getByRole('button', { name: 'Delete' }),
  ).toBeHidden()
})

test('searches the standard LUTs and pages through them, kept in the address', async ({
  page,
}) => {
  await page.goto('/luts?collection=cinematic')
  await page.waitForLoadState('networkidle')
  const tiles = page
    .getByRole('list', { name: 'LUTs' })
    .getByRole('button', { name: /^Select / })
  const first = await tiles.first().getAttribute('title')
  if (first === null) throw new Error('No standard LUT.')

  await page.getByRole('button', { name: 'Next' }).click()
  await expect(page).toHaveURL(/after=/)
  await expect(tiles.first()).not.toHaveAttribute('title', first)

  await page.getByRole('searchbox', { name: 'Search LUTs' }).fill(first)
  await expect(page).toHaveURL(/q=/)
  await expect(tiles.first()).toHaveAttribute('title', first)
  await page.reload()
  await expect(tiles.first()).toHaveAttribute('title', first)
  await expect(
    page.getByRole('searchbox', { name: 'Search LUTs' }),
  ).toHaveValue(first)
})

test('shows a recipe edited on the command line where it uses a LUT', async ({
  page,
}, testInfo) => {
  const file = testInfo.outputPath('recipe-base.cube')
  await writeFile(
    file,
    cubeFile(2, (value) => value / 3),
  )
  const { lut } = await cliResult(
    E2E_STORE,
    ['lut', 'import', file, ...USER],
    ImportResult,
  )
  const invert = await lutNamed('invert')
  if (invert === undefined) throw new Error('The LUT was not imported.')
  await page.goto('/luts')
  await page.waitForLoadState('networkidle')
  await page.getByRole('button', { name: 'Select recipe-base' }).click()
  const users = details(page).getByRole('list', { name: 'Used by' })
  await expect(users).toBeHidden()

  await images(E2E_STORE, [
    'lut',
    'step',
    'add',
    invert,
    '--lut',
    lut.id,
    ...USER,
  ])

  await expect(users.getByText('invert (recipe)')).toBeVisible()
  await expect(
    details(page).getByRole('button', { name: 'Delete' }),
  ).toBeDisabled()
  await images(E2E_STORE, ['lut', 'undo', invert, ...USER])
  await expect(users).toBeHidden()
})

test('deletes a LUT nothing uses, and an open tab lets go of it', async ({
  page,
}, testInfo) => {
  const file = testInfo.outputPath('spare.cube')
  await writeFile(
    file,
    cubeFile(2, (value) => value / 2),
  )
  await cliResult(E2E_STORE, ['lut', 'import', file, ...USER], ImportResult)
  await page.goto('/luts')
  await page.waitForLoadState('networkidle')
  const tile = page.getByRole('button', { name: 'Select spare' })
  await tile.click()

  await details(page).getByRole('button', { name: 'Delete' }).click()
  await page
    .getByRole('alertdialog', { name: 'Delete spare?' })
    .getByRole('button', { name: 'Delete' })
    .click()

  await expect(tile).toBeHidden()
  expect(await lutNamed('spare')).toBeUndefined()
})
