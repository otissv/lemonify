import path from 'node:path'

import { expect, test } from '@playwright/test'
import type { Locator, Page } from '@playwright/test'
import sharp from 'sharp'
import { z } from 'zod'

import { SourcesResult, cliResult, images } from './cli.ts'
import { E2E_STORE } from './database.ts'
import { SCRATCH_ACCOUNTS } from './global-setup.ts'
import { newWorkflow } from './workflow-page.ts'

/**
 * The library page on the website, and the same library from the command
 * line: what one does, the other sees. The account is the spec's own, so the
 * images it uploads and deletes are nobody else's.
 */
const ACCOUNT = SCRATCH_ACCOUNTS.library
const USER = ['--user', ACCOUNT.user.name]

test.use({ storageState: ACCOUNT.authFile })
test.describe.configure({ mode: 'serial', timeout: 120_000 })

const UsageResult = z.object({
  users: z.array(
    z.object({
      kind: z.enum(['document', 'workflow']),
      id: z.string(),
      name: z.string(),
    }),
  ),
})
const DeleteOutcome = z.object({
  command: z.literal('source delete'),
  result: z.object({
    deleted: z.array(z.string()),
    refused: z.array(
      z.object({ id: z.string(), kind: z.string(), reason: z.string() }),
    ),
  }),
})

async function picture(
  folder: string,
  name: string,
  colour: string,
): Promise<string> {
  const file = path.join(folder, name)
  await sharp({
    create: { width: 48, height: 32, channels: 3, background: colour },
  })
    .png()
    .toFile(file)
  return file
}

function details(page: Page): Locator {
  return page.getByRole('dialog', { name: 'Details' })
}

function grid(page: Page): Locator {
  return page.getByRole('list', { name: 'Images', exact: true })
}

async function openLibrary(page: Page): Promise<void> {
  await page.goto('/library')
  await page.waitForLoadState('networkidle')
  await expect(
    page.getByRole('heading', { name: 'Library', level: 1 }),
  ).toBeVisible()
}

async function sourceId(fileName: string): Promise<string> {
  const { sources } = await cliResult(
    E2E_STORE,
    ['source', 'list', ...USER],
    SourcesResult,
  )
  const found = sources.find((source) => source.fileName === fileName)
  if (found === undefined) throw new Error(`No source named ${fileName}`)
  return found.id
}

const FLOW = 'Library flow'

test.describe('an empty library', () => {
  const EMPTY = SCRATCH_ACCOUNTS.libraryEmpty
  const EMPTY_USER = ['--user', EMPTY.user.name]
  test.use({ storageState: EMPTY.authFile })

  test('says it is empty once every image is deleted with the command line', async ({
    page,
  }) => {
    const { sources } = await cliResult(
      E2E_STORE,
      ['source', 'list', ...EMPTY_USER],
      SourcesResult,
    )
    expect(sources.length).toBeGreaterThan(0)
    await openLibrary(page)

    const outcome = await images(E2E_STORE, [
      'source',
      'delete',
      ...sources.map(({ id }) => id),
      ...EMPTY_USER,
    ])

    expect(DeleteOutcome.parse(outcome.json).result.refused).toEqual([])
    await expect(page.getByText('Your library is empty.')).toBeVisible()
    await expect(grid(page).getByRole('listitem')).toHaveCount(0)
  })
})

test('opens from the home page and Alt+L, and uploads images chosen and dropped', async ({
  page,
}, testInfo) => {
  await page.goto('/')
  await page.waitForLoadState('networkidle')
  await page.getByRole('link', { name: 'Library' }).click()
  await expect(page).toHaveURL(/\/library$/)
  await page.goto('/')
  await page.waitForLoadState('networkidle')
  await page.keyboard.press('Alt+KeyL')
  await expect(page).toHaveURL(/\/library$/)
  await expect(page.getByRole('tab', { name: 'Images' })).toHaveAttribute(
    'aria-selected',
    'true',
  )

  const folder = testInfo.outputPath()
  await page
    .getByLabel('Upload images… file')
    .setInputFiles([
      await picture(folder, 'red.png', '#cc3333'),
      await picture(folder, 'green.png', '#33cc33'),
    ])
  await expect(
    page.getByRole('status', { name: 'Upload progress' }),
  ).toHaveText('2 of 2 uploaded')
  await expect(
    grid(page).getByRole('button', { name: 'Select red.png' }),
  ).toBeVisible()
  await expect(
    grid(page).getByRole('button', { name: 'Select green.png' }),
  ).toBeVisible()

  const blue = await picture(folder, 'blue.png', '#3333cc')
  const transfer = await page.evaluateHandle(
    async ({ bytes, name }) => {
      const data = new DataTransfer()
      data.items.add(
        new File([new Uint8Array(bytes)], name, { type: 'image/png' }),
      )
      return data
    },
    { bytes: [...(await sharp(blue).toBuffer())], name: 'blue.png' },
  )
  const zone = page.getByRole('region', { name: 'Library images' })
  await zone.dispatchEvent('dragover', { dataTransfer: transfer })
  await zone.dispatchEvent('drop', { dataTransfer: transfer })
  await expect(
    grid(page).getByRole('button', { name: 'Select blue.png' }),
  ).toBeVisible()
})

test('searches and sorts, and shows one image’s details', async ({ page }) => {
  await openLibrary(page)
  await page.getByRole('searchbox', { name: 'Search the library' }).fill('re')
  await expect(grid(page).getByRole('listitem')).toHaveCount(2)
  await page.getByRole('searchbox', { name: 'Search the library' }).fill('')
  await page.getByRole('combobox', { name: 'Sort by' }).selectOption('Name')
  const names = await grid(page)
    .getByRole('listitem')
    .locator('span')
    .allTextContents()
  expect(names).toEqual([...names].sort((a, b) => a.localeCompare(b)))

  await grid(page).getByRole('button', { name: 'Select red.png' }).click()
  await expect(
    details(page).getByRole('heading', { name: 'red.png' }),
  ).toBeVisible()
  await expect(details(page)).toContainText('48 × 32 px')
  await expect(details(page)).toContainText('image/png')
  await expect(
    details(page).getByText('Nothing uses this image.'),
  ).toBeVisible()
})

test('keeps the search in the address and the sort in this browser after a reload (UI persistence decisions 1 to 3)', async ({
  page,
}) => {
  await openLibrary(page)
  await page.getByRole('searchbox', { name: 'Search the library' }).fill('re')
  await expect(page).toHaveURL(/[?&]q=re(&|$)/)
  await page.getByRole('combobox', { name: 'Sort by' }).selectOption('Name')
  await grid(page).getByRole('button', { name: 'Select red.png' }).click()

  await page.reload()
  await expect(
    page.getByRole('searchbox', { name: 'Search the library' }),
  ).toHaveValue('re')
  await expect(grid(page).getByRole('listitem')).toHaveCount(2)
  await expect(page.getByRole('combobox', { name: 'Sort by' })).toHaveValue(
    'name',
  )
  await expect(
    details(page).getByRole('heading', { name: 'red.png' }),
  ).toHaveCount(0)
})

test('opens an image as a new document, which then uses it', async ({
  page,
}) => {
  await openLibrary(page)
  await grid(page).getByRole('button', { name: 'Select red.png' }).click()
  await details(page)
    .getByRole('button', { name: 'Open as new document' })
    .click()
  await page.waitForURL(/\/documents\//)

  await openLibrary(page)
  await grid(page).getByRole('button', { name: 'Select red.png' }).click()
  const users = details(page).getByRole('list', { name: 'Used by' })
  await expect(users.getByRole('link', { name: 'red' })).toHaveAttribute(
    'href',
    /\/documents\//,
  )
  await expect(
    details(page).getByRole('button', { name: 'Delete' }),
  ).toBeDisabled()

  const usage = await cliResult(
    E2E_STORE,
    ['source', 'usage', await sourceId('red.png'), ...USER],
    UsageResult,
  )
  expect(usage.users).toEqual([
    expect.objectContaining({ kind: 'document', name: 'red' }),
  ])
})

test('adds images to a workflow and runs it on them', async ({ page }) => {
  await newWorkflow(page, FLOW)
  await openLibrary(page)
  await grid(page).getByRole('button', { name: 'Select green.png' }).click()
  await grid(page).getByRole('checkbox', { name: 'Select blue.png' }).check()
  await expect(
    details(page).getByRole('heading', { name: '2 images selected' }),
  ).toBeVisible()

  await details(page).getByRole('button', { name: 'Add to workflow…' }).click()
  const add = page.getByRole('dialog', { name: 'Add to workflow' })
  await add.getByRole('combobox', { name: 'Workflow' }).selectOption(FLOW)
  await add.getByRole('button', { name: 'Add' }).click()
  await expect(details(page).getByRole('status')).toHaveText(
    `Added 2 images to ${FLOW}.`,
  )

  await details(page)
    .getByRole('button', { name: 'Run workflow on these…' })
    .click()
  const run = page.getByRole('dialog', { name: 'Run a workflow' })
  await expect(run.getByRole('combobox', { name: 'Workflow' })).toHaveValue(
    /.+/,
  )
  await run.getByRole('button', { name: 'Run' }).click()
  await expect(details(page).getByRole('status')).toContainText(
    `Started a run of ${FLOW} on 2 images.`,
  )

  await grid(page).getByRole('button', { name: 'Select green.png' }).click()
  await expect(
    details(page)
      .getByRole('list', { name: 'Used by' })
      .getByRole('link', { name: FLOW }),
  ).toBeVisible()
  await expect(
    details(page).getByRole('button', { name: 'Delete' }),
  ).toBeDisabled()
})

test('shows images added and deleted with the command line, without a reload, and lets go of a deleted one', async ({
  page,
}, testInfo) => {
  await openLibrary(page)
  const fox = await picture(testInfo.outputPath(), 'fox.png', '#cc7733')

  const added = await cliResult(
    E2E_STORE,
    ['source', 'add', fox, ...USER],
    z.object({ source: z.object({ id: z.string() }) }),
  )
  const tile = grid(page).getByRole('button', { name: 'Select fox.png' })
  await expect(tile).toBeVisible()
  await tile.click()
  await expect(
    details(page).getByRole('heading', { name: 'fox.png' }),
  ).toBeVisible()

  const deleted = await images(E2E_STORE, [
    'source',
    'delete',
    added.source.id,
    ...USER,
  ])
  expect(deleted.code).toBe(0)
  await expect(tile).toBeHidden()
  await expect(
    details(page).getByText('Select an image to see its details.'),
  ).toBeVisible()
})

test('puts the details under the images on a narrow screen, so they cover none', async ({
  page,
}) => {
  await page.setViewportSize({ width: 420, height: 800 })
  await openLibrary(page)
  await grid(page).getByRole('button', { name: 'Select red.png' }).click()

  const images = await page
    .getByRole('region', { name: 'Library images' })
    .boundingBox()
  const panel = await details(page).boundingBox()
  if (images === null || panel === null) throw new Error('Not laid out.')
  expect(panel.y).toBeGreaterThanOrEqual(images.y + images.height - 1)
  await expect(
    details(page).getByRole('heading', { name: 'red.png' }),
  ).toBeVisible()
})

test('deletes images nothing uses, keeps the others with the reason, on both front doors', async ({
  page,
}, testInfo) => {
  const folder = testInfo.outputPath()
  const spare = await picture(folder, 'spare.png', '#999999')
  const added = await cliResult(
    E2E_STORE,
    ['source', 'add', spare, ...USER],
    z.object({ source: z.object({ id: z.string() }) }),
  )
  const green = await sourceId('green.png')
  const refused = await images(E2E_STORE, ['source', 'delete', green, ...USER])
  expect(refused.code).toBe(4)
  expect(DeleteOutcome.parse(refused.json).result.refused).toEqual([
    {
      id: green,
      kind: 'conflict',
      reason: `This image is used by the workflow "${FLOW}". Remove it from there first.`,
    },
  ])

  await openLibrary(page)
  await grid(page).getByRole('button', { name: 'Select green.png' }).click()
  await grid(page).getByRole('checkbox', { name: 'Select spare.png' }).check()
  await details(page).getByRole('button', { name: 'Delete' }).click()
  const confirm = page.getByRole('alertdialog', { name: 'Delete 2 images?' })
  await confirm.getByRole('button', { name: 'Delete' }).click()

  await expect(details(page).getByRole('alert')).toHaveText(
    `green.png was not deleted: This image is used by the workflow "${FLOW}". Remove it from there first.`,
  )
  await expect(
    grid(page).getByRole('button', { name: 'Select spare.png' }),
  ).toBeHidden()
  const { sources } = await cliResult(
    E2E_STORE,
    ['source', 'list', ...USER],
    SourcesResult,
  )
  expect(sources.map(({ id }) => id)).not.toContain(added.source.id)
  expect(sources.map(({ id }) => id)).toContain(green)
})
