import { readFileSync } from 'node:fs'

import { expect, test } from '@playwright/test'
import type { Locator, Page } from '@playwright/test'

import { SCRATCH_ACCOUNTS } from './global-setup.ts'
import type { Manifest } from './seed.ts'
import {
  addTool,
  diagram,
  floatingPanel,
  menu,
  moveToolsAside,
  newWorkflow,
  node,
  nodeLabels,
  options,
  selectNode,
  sidePanel,
  uniqueName,
} from './workflow-page.ts'
import { SHOWN_PICTURE } from './picture.ts'

const ACCOUNT = SCRATCH_ACCOUNTS.workflowDiagram
/** Wide enough that the diagram fits these workflows at React Flow's smallest zoom, so no drag reaches the edge, where React Flow pans. */
test.use({
  storageState: ACCOUNT.authFile,
  viewport: { width: 1920, height: 1080 },
})

type Point = { x: number; y: number }

async function boxOf(locator: Locator) {
  const box = await locator.boundingBox()
  if (box === null) throw new Error('The node is not on screen.')
  return box
}

/**
 * Gives the diagram the whole width (the side panel closed, the Tools panel
 * folded into a corner) and fits every node in view with its Fit View button.
 * Selecting a node opens the side panel again, so this is done before each
 * drag.
 */
async function fitDiagram(page: Page): Promise<void> {
  if ((await sidePanel(page).count()) > 0) {
    await menu(page, 'View', 'Step preview')
    await expect(sidePanel(page)).toHaveCount(0)
  }
  const collapse = floatingPanel(page).getByRole('button', {
    name: 'Collapse panel',
  })
  if ((await collapse.count()) > 0) await moveToolsAside(page)
  await diagram(page).locator('.react-flow__controls-fitview').click()
}

/** The middle of the gap between two nodes of a row. */
async function between(a: Locator, b: Locator): Promise<Point> {
  const left = await boxOf(a)
  const right = await boxOf(b)
  return {
    x: (left.x + left.width + right.x) / 2,
    y: left.y + left.height / 2,
  }
}

/** Presses on a node and moves the pointer to a point, without letting go. */
async function startDrag(page: Page, from: Locator, to: Point): Promise<void> {
  const box = await boxOf(from)
  await page.mouse.move(box.x + box.width / 2, box.y + 24)
  await page.mouse.down()
  await page.mouse.move(to.x, to.y, { steps: 12 })
}

async function drag(page: Page, from: Locator, to: Point): Promise<void> {
  await startDrag(page, from, to)
  await page.mouse.up()
}

/** Whether one node is drawn inside another. */
async function isInside(inner: Locator, outer: Locator): Promise<boolean> {
  const a = await boxOf(inner)
  const b = await boxOf(outer)
  return (
    a.x >= b.x &&
    a.y >= b.y &&
    a.x + a.width <= b.x + b.width &&
    a.y + a.height <= b.y + b.height
  )
}

function marker(page: Page): Locator {
  return diagram(page).locator('[data-slot="drop-marker"]')
}

test.describe('the workflow diagram', () => {
  test.beforeEach(async ({ page }, testInfo) => {
    await newWorkflow(page, uniqueName(testInfo, 'Diagram'))
  })

  test('drags a step to a new place, keeps it after a reload, and undo puts it back', async ({
    page,
  }) => {
    await addTool(page, 'Geometry', 'Resize')
    await addTool(page, 'Geometry', 'Rotate')
    await fitDiagram(page)

    await drag(
      page,
      node(page, 'Rotate'),
      await between(node(page, 'Input layer'), node(page, 'Resize')),
    )

    const moved = [
      'Canvas',
      'Input images',
      'Input layer',
      'Rotate',
      'Resize',
      'Output',
    ]
    await expect.poll(() => nodeLabels(page)).toEqual(moved)
    await expect(marker(page)).toHaveCount(0)
    await page.reload()
    await expect.poll(() => nodeLabels(page)).toEqual(moved)

    await menu(page, 'Edit', 'Undo')
    await expect
      .poll(() => nodeLabels(page))
      .toEqual([
        'Canvas',
        'Input images',
        'Input layer',
        'Resize',
        'Rotate',
        'Output',
      ])
  })

  test('drags a step into a group and out again, and a group with its steps', async ({
    page,
  }) => {
    await addTool(page, 'Layers', 'Group')
    await addTool(page, 'Filters', 'Blur')
    await selectNode(page, 'Input layer')
    await addTool(page, 'Geometry', 'Rotate')
    await fitDiagram(page)
    const group = node(page, 'Group')
    await expect.poll(() => isInside(node(page, 'Blur'), group)).toBe(true)

    const blur = await boxOf(node(page, 'Blur'))
    const frame = await boxOf(group)
    await drag(page, node(page, 'Rotate'), {
      x: (blur.x + blur.width + frame.x + frame.width) / 2,
      y: blur.y + blur.height / 2,
    })
    await expect.poll(() => isInside(node(page, 'Rotate'), group)).toBe(true)

    await fitDiagram(page)
    await drag(
      page,
      node(page, 'Rotate'),
      await between(group, node(page, 'Output')),
    )
    await expect.poll(() => isInside(node(page, 'Rotate'), group)).toBe(false)
    await expect
      .poll(() => nodeLabels(page))
      .toEqual([
        'Canvas',
        'Input images',
        'Input layer',
        'Group',
        'Blur',
        'Rotate',
        'Output',
      ])

    await fitDiagram(page)
    const header = await boxOf(group)
    await page.mouse.move(header.x + 40, header.y + 16)
    await page.mouse.down()
    const target = await between(
      node(page, 'Input images'),
      node(page, 'Input layer'),
    )
    await page.mouse.move(target.x, target.y, { steps: 12 })
    await page.mouse.up()
    await expect
      .poll(() => nodeLabels(page))
      .toEqual([
        'Canvas',
        'Input images',
        'Group',
        'Blur',
        'Input layer',
        'Rotate',
        'Output',
      ])
    await expect.poll(() => isInside(node(page, 'Blur'), group)).toBe(true)
  })

  test('does not drag Canvas, Input images or Output', async ({ page }) => {
    await addTool(page, 'Geometry', 'Resize')
    await fitDiagram(page)
    const before = await nodeLabels(page)
    const gap = await between(node(page, 'Input layer'), node(page, 'Resize'))

    for (const fixed of ['Canvas', 'Input images', 'Output']) {
      await startDrag(page, node(page, fixed), gap)
      await expect(marker(page)).toHaveCount(0)
      await page.mouse.up()
    }
    expect(await nodeLabels(page)).toEqual(before)
  })

  test('shows the marker while dragging, and Escape cancels the drag', async ({
    page,
  }) => {
    await addTool(page, 'Geometry', 'Resize')
    await addTool(page, 'Geometry', 'Rotate')
    await fitDiagram(page)
    const before = await nodeLabels(page)

    await startDrag(
      page,
      node(page, 'Rotate'),
      await between(node(page, 'Input layer'), node(page, 'Resize')),
    )
    await expect(marker(page)).toHaveAttribute('data-state', 'allowed')
    await page.keyboard.press('Escape')
    await expect(marker(page)).toHaveCount(0)
    await page.mouse.up()

    expect(await nodeLabels(page)).toEqual(before)
  })

  test('says why a place is refused, and makes no change there', async ({
    page,
  }) => {
    await addTool(page, 'Layers', 'Group')
    await options(page)
      .getByRole('switch', { name: 'Embedded document layer' })
      .click()
    await selectNode(page, 'Input layer')
    await addTool(page, 'Layers', 'Group')
    await addTool(page, 'Filters', 'Blur')
    await fitDiagram(page)
    const before = await nodeLabels(page)

    const blur = await boxOf(node(page, 'Blur'))
    const group = await boxOf(node(page, 'Group'))
    const embedded = await boxOf(node(page, 'Embedded document layer'))
    await page.mouse.move(embedded.x + 40, embedded.y + 16)
    await page.mouse.down()
    await page.mouse.move(
      (blur.x + blur.width + group.x + group.width) / 2,
      blur.y + blur.height / 2,
      { steps: 12 },
    )
    await expect(marker(page)).toHaveAttribute('data-state', 'refused')
    await expect(diagram(page).getByRole('status')).toHaveText(
      'A group cannot hold an embedded document layer.',
    )
    await page.mouse.up()

    await expect(marker(page)).toHaveCount(0)
    expect(await nodeLabels(page)).toEqual(before)
  })

  test('moves the selected node within its list with Alt+] and Alt+[', async ({
    page,
  }) => {
    await addTool(page, 'Geometry', 'Resize')
    await addTool(page, 'Geometry', 'Rotate')
    await selectNode(page, 'Rotate')

    await page.keyboard.press('Alt+BracketRight')
    await expect
      .poll(() => nodeLabels(page))
      .toEqual([
        'Canvas',
        'Input images',
        'Input layer',
        'Rotate',
        'Resize',
        'Output',
      ])
    await page.keyboard.press('Alt+BracketLeft')
    await expect
      .poll(() => nodeLabels(page))
      .toEqual([
        'Canvas',
        'Input images',
        'Input layer',
        'Resize',
        'Rotate',
        'Output',
      ])
  })

  test('moves a step into a group with Move to…, from the keyboard', async ({
    page,
  }) => {
    await addTool(page, 'Layers', 'Group')
    await selectNode(page, 'Input layer')
    await addTool(page, 'Geometry', 'Rotate')

    await options(page).getByRole('button', { name: 'Move Rotate to…' }).focus()
    await page.keyboard.press('Enter')
    await expect(page.getByRole('menuitem', { name: 'Group' })).toBeFocused()
    await page.keyboard.press('Enter')

    await fitDiagram(page)
    await expect
      .poll(() => isInside(node(page, 'Rotate'), node(page, 'Group')))
      .toBe(true)
    await menu(page, 'Edit', 'Undo')
    await expect
      .poll(() => isInside(node(page, 'Rotate'), node(page, 'Group')))
      .toBe(false)
  })
})

test('the document editor moves a step out of a group with Move to… in its ⋯ menu', async ({
  page,
}) => {
  const manifest: Manifest = JSON.parse(
    readFileSync(ACCOUNT.manifestFile, 'utf8'),
  )
  const sourceName = 'blur-default'
  const documentId = manifest[sourceName]
  if (documentId === undefined) throw new Error('No document to open.')
  await page.goto(`/documents/${documentId}`)
  await expect(page.locator(SHOWN_PICTURE)).toBeVisible()
  await page
    .getByRole('button', { name: `Show steps of ${sourceName}` })
    .click()
  const steps = page.getByRole('list', {
    name: `Steps of ${sourceName}`,
    exact: true,
  })
  await steps.getByRole('button', { name: 'Blur', exact: true }).click()
  await page
    .getByRole('toolbar', { name: 'Image tools' })
    .getByRole('button', { name: 'Group selected steps' })
    .click()
  const inside = steps.getByRole('list', { name: 'Steps in Group' })
  await expect(
    inside.getByRole('button', { name: 'Blur', exact: true }),
  ).toBeVisible()

  await inside.getByRole('button', { name: 'More actions for Blur' }).click()
  await page.getByRole('menuitem', { name: 'Top of the pipeline' }).click()

  await expect(
    inside.getByRole('button', { name: 'Blur', exact: true }),
  ).toHaveCount(0)
  await expect(
    steps.getByRole('button', { name: 'Blur', exact: true }),
  ).toBeVisible()
  await page.keyboard.press('Control+KeyZ')
  await expect(
    inside.getByRole('button', { name: 'Blur', exact: true }),
  ).toBeVisible()
})
