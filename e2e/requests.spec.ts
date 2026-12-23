import { readFileSync } from 'node:fs'

import { expect, test } from '@playwright/test'
import type { Page } from '@playwright/test'

import { SCRATCH_ACCOUNTS } from './global-setup.ts'
import { expectPictureShown } from './picture.ts'
import type { Manifest } from './seed.ts'
import { newWorkflow, uniqueName } from './workflow-page.ts'

/**
 * How many times a tab asks the server for data: nothing while the person only
 * looks, and once for each change (section 1 of the server data to-do).
 * Pictures are not counted.
 */
const ACCOUNT = SCRATCH_ACCOUNTS.requests
const manifest: Manifest = JSON.parse(
  readFileSync(ACCOUNT.manifestFile, 'utf8'),
)
const DATA_ADDRESS = /\/api\/v1\//
const PICTURE_ADDRESS =
  /\/(renders|pictures|preview-copies)\/|\/images\/[^/]+\/file$/
/** Long enough for a live update to arrive and be answered with a read. */
const QUIET_MS = 1500

test.use({ storageState: ACCOUNT.authFile })
test.describe.configure({ mode: 'serial' })

async function openDocument(page: Page): Promise<void> {
  const documentId = manifest['blur-default']
  if (documentId === undefined) throw new Error('No document to open.')
  await page.goto(`/documents/${documentId}`)
  await expectPictureShown(page)
  await page.waitForLoadState('networkidle')
  await page.waitForTimeout(QUIET_MS)
}

/** What was asked for while `act` was done and until its live updates have come. */
async function askedDuring(
  page: Page,
  act: () => Promise<void>,
): Promise<string[]> {
  const asked: string[] = []
  const note = (request: { method(): string; url(): string }): void => {
    const { pathname } = new URL(request.url())
    if (DATA_ADDRESS.test(pathname) && !PICTURE_ADDRESS.test(pathname)) {
      asked.push(`${request.method()} ${pathname}`)
    }
  }
  page.on('request', note)
  await act()
  await page.waitForTimeout(QUIET_MS)
  page.off('request', note)
  return asked
}

test('pointing at a link asks for nothing', async ({ page }) => {
  await openDocument(page)
  const links = page
    .getByRole('list', { name: 'Open images' })
    .getByRole('link')
  expect(
    await askedDuring(page, async () => {
      for (const index of [0, 1, 2]) await links.nth(index).hover()
    }),
  ).toEqual([])
})

test('switching a layer off asks once, the bottom one included', async ({
  page,
}) => {
  await openDocument(page)
  await page
    .getByRole('button', { name: 'Show steps of blur-default', exact: true })
    .click()
  const steps = page.getByRole('list', {
    name: 'Steps of blur-default',
    exact: true,
  })
  const switches = steps.getByRole('button', { name: /^(Hide|Show) / })
  await expect(switches.first()).toBeVisible()
  await page.waitForTimeout(QUIET_MS)
  for (const layer of [switches.first(), switches.last()]) {
    for (const _onAndOff of [0, 1]) {
      expect(await askedDuring(page, () => layer.click())).toEqual([
        expect.stringMatching(/^POST .*\/changes$/),
      ])
    }
  }
})

test('a rename and a move each ask once', async ({ page }) => {
  await openDocument(page)
  const list = page.getByRole('list', { name: 'Open images' })
  const link = list.getByRole('link').nth(1)
  const name = (await link.textContent()) ?? ''
  const saved = [expect.stringMatching(/^PATCH \/api\/v1\/documents\//)]

  expect(
    await askedDuring(page, async () => {
      await link.press('F2')
      await page
        .getByRole('textbox', { name: 'Document name' })
        .fill(`${name} renamed`)
      await page.keyboard.press('Enter')
    }),
  ).toEqual(saved)
  expect(await askedDuring(page, () => link.press('Alt+ArrowUp'))).toEqual(
    saved,
  )
  await expect(list.getByRole('link').first()).toHaveText(`${name} renamed`)
})

test('a workflow’s page asks for nothing while the person only looks, and a rename asks once', async ({
  page,
}, testInfo) => {
  const name = uniqueName(testInfo, 'Quiet')
  await newWorkflow(page, name)
  await page.waitForLoadState('networkidle')
  await page.waitForTimeout(QUIET_MS)
  expect(await askedDuring(page, () => page.waitForTimeout(QUIET_MS))).toEqual(
    [],
  )

  const link = page
    .getByRole('list', { name: 'Workflows' })
    .getByRole('link', { name, exact: true })
  expect(
    await askedDuring(page, async () => {
      await link.press('F2')
      await page
        .getByRole('textbox', { name: 'Document name' })
        .fill(`${name} renamed`)
      await page.keyboard.press('Enter')
    }),
  ).toEqual([expect.stringMatching(/^PATCH \/api\/v1\/workflows\//)])
})

/** Last, since the document it makes has the name of one the others look for. */
test('opening a library image asks once for each thing the new page needs', async ({
  page,
}) => {
  await page.goto('/library')
  await page
    .getByRole('list', { name: 'Images', exact: true })
    .getByRole('button')
    .first()
    .click()
  await page.waitForLoadState('networkidle')
  await page.waitForTimeout(QUIET_MS)

  const asked = await askedDuring(page, async () => {
    await page.getByRole('button', { name: 'Open as new document' }).click()
    await expectPictureShown(page)
  })

  // What uses the image chosen, which the new document now does.
  const usage = expect.stringMatching(/^GET \/api\/v1\/images\/[^/]+\/usage$/)
  const drawing = expect.stringMatching(
    /^GET \/api\/v1\/documents\/[^/]+\/drawing$/,
  )
  expect(asked).toHaveLength(6)
  expect(asked).toEqual(
    expect.arrayContaining([
      'POST /api/v1/documents',
      'GET /api/v1/documents',
      'GET /api/v1/users/me',
      'GET /api/v1/ai-tools',
      usage,
      drawing,
    ]),
  )
})
