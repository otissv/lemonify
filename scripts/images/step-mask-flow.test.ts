// @vitest-environment node
import path from 'node:path'

import sharp from 'sharp'
import { describe, expect, it } from 'vitest'

import { cli, flow, makeImage, setUpFlowFolders } from './flow-test-kit.ts'

setUpFlowFolders()

interface Step {
  id: string
  kind: string
  mask?: unknown
  painting?: unknown
}

type Doc = {
  document: { id: string; pipeline: { steps: Step[] } }
}

const LEFT_HALF = {
  steps: [
    {
      op: 'shape',
      mode: 'add',
      strength: 100,
      shape: { kind: 'rectangle', from: [0, 0], to: [32, 48] },
    },
  ],
}

async function pixel(file: string, x: number, y: number): Promise<number[]> {
  const { data, info } = await sharp(file)
    .ensureAlpha()
    .raw()
    .toBuffer({ resolveWithObject: true })
  const start = (y * info.width + x) * info.channels
  return [...data.subarray(start, start + info.channels)]
}

async function exported(documentId: string): Promise<string> {
  const out = path.join(flow.workDir, `${crypto.randomUUID()}.png`)
  await cli('export', documentId, '--out', out, '--format', 'png')
  return out
}

/** A document with its image and a negate step after it, and the ids of both. */
async function negated(): Promise<{
  documentId: string
  layerId: string
  negateId: string
  plain: string
}> {
  const { source } = await cli<{ source: { id: string } }>(
    'source',
    'add',
    await makeImage('base.png'),
  )
  const { document } = await cli<Doc>('document', 'create', source.id)
  const plain = await exported(document.id)
  const added = await cli<Doc>(
    'document',
    'step',
    'add',
    document.id,
    '--op',
    'negate',
  )
  return {
    documentId: document.id,
    layerId: document.pipeline.steps[0]?.id ?? '',
    negateId: added.document.pipeline.steps.at(-1)?.id ?? '',
    plain,
  }
}

function set(
  documentId: string,
  stepId: string,
  ...flags: string[]
): Promise<Doc> {
  return cli<Doc>('document', 'step', 'set', documentId, stepId, ...flags)
}

describe("a step's own mask through the CLI (masks decisions 3, 5 and 7)", () => {
  it('changes the picture only where the mask shows, and undo takes it back', async () => {
    const { documentId, negateId, plain } = await negated()
    const whole = await exported(documentId)

    const { document } = await set(
      documentId,
      negateId,
      '--mask',
      JSON.stringify(LEFT_HALF),
    )
    const masked = await exported(documentId)

    expect(document.pipeline.steps.at(-1)?.mask).toEqual({
      density: 100,
      ...LEFT_HALF,
      enabled: true,
      pinned: false,
    })
    expect(await pixel(masked, 10, 10)).toEqual(await pixel(whole, 10, 10))
    expect(await pixel(masked, 50, 10)).toEqual(await pixel(plain, 50, 10))
    await cli('document', 'undo', documentId)
    expect(await pixel(await exported(documentId), 50, 10)).toEqual(
      await pixel(whole, 50, 10),
    )
  })

  it('switches the mask off and on, pins it, and deletes it, each as one change', async () => {
    const { documentId, layerId, negateId } = await negated()
    const whole = await exported(documentId)
    await set(documentId, negateId, '--mask', JSON.stringify(LEFT_HALF))

    await set(documentId, negateId, '--mask-enabled', 'off')
    expect(await pixel(await exported(documentId), 50, 10)).toEqual(
      await pixel(whole, 50, 10),
    )
    const on = await set(documentId, negateId, '--mask-enabled', 'on')
    expect(on.document.pipeline.steps.at(-1)?.mask).toMatchObject({
      enabled: true,
    })

    await set(documentId, layerId, '--mask', JSON.stringify(LEFT_HALF))
    const pinned = await set(documentId, layerId, '--mask-pinned', 'on')
    expect(pinned.document.pipeline.steps[0]?.mask).toMatchObject({
      pinned: true,
    })

    const gone = await set(documentId, negateId, '--no-mask')
    expect(gone.document.pipeline.steps.at(-1)).not.toHaveProperty('mask')
    expect(await pixel(await exported(documentId), 10, 10)).toEqual(
      await pixel(whole, 10, 10),
    )
  })

  it('refuses a switch on a step with no mask, and flags that do not go together', async () => {
    const { documentId, negateId } = await negated()

    await expect(
      set(documentId, negateId, '--mask-pinned', 'on'),
    ).rejects.toThrow(/has no mask/)
    await expect(
      set(
        documentId,
        negateId,
        '--no-mask',
        '--mask',
        JSON.stringify(LEFT_HALF),
      ),
    ).rejects.toThrow(/--no-mask/)
    await expect(
      set(
        documentId,
        negateId,
        '--mask',
        JSON.stringify(LEFT_HALF),
        '--options',
        '{}',
      ),
    ).rejects.toThrow(/--mask/)
  })
})

describe('no Apply mask through the CLI (masks decision 23)', () => {
  it('refuses --apply-mask as an unknown flag', async () => {
    const { documentId, layerId } = await negated()
    await set(documentId, layerId, '--mask', JSON.stringify(LEFT_HALF))
    await expect(set(documentId, layerId, '--apply-mask')).rejects.toThrow()
  })
})

describe('Mask from selection through the CLI (masks decision 11)', () => {
  it('gives the layer the selection as its mask, as one change that also deselects', async () => {
    const { documentId, layerId } = await negated()
    await set(documentId, layerId, '--mask', JSON.stringify(LEFT_HALF))
    const byJson = await exported(documentId)
    await set(documentId, layerId, '--no-mask')
    await cli(
      'document',
      'select',
      documentId,
      layerId,
      '--rectangle',
      '0,0,32,48',
    )

    const { document } = await set(
      documentId,
      layerId,
      '--mask-from-selection',
      'reveal',
    )
    const fromSelection = await exported(documentId)

    expect(document.pipeline.steps[0]).not.toHaveProperty('selection')
    expect(await pixel(fromSelection, 10, 10)).toEqual(
      await pixel(byJson, 10, 10),
    )
    expect(await pixel(fromSelection, 50, 10)).toEqual(
      await pixel(byJson, 50, 10),
    )
    const undone = await cli<Doc>('document', 'undo', documentId)
    expect(undone.document.pipeline.steps[0]).toHaveProperty('selection')
    expect(undone.document.pipeline.steps[0]).not.toHaveProperty('mask')
  })

  it('refuses a layer with nothing selected', async () => {
    const { documentId, layerId } = await negated()
    await expect(
      set(documentId, layerId, '--mask-from-selection', 'hide'),
    ).rejects.toThrow(/Select an area first/)
  })
})

describe('moving and copying a mask through the CLI (masks decision 17)', () => {
  it('copies a mask to another step where it shows on the canvas, and moves it as one change undo takes back', async () => {
    const { documentId, layerId, negateId } = await negated()
    await set(documentId, layerId, '--mask', JSON.stringify(LEFT_HALF))

    const copied = await set(documentId, negateId, '--copy-mask-from', layerId)
    expect(copied.document.pipeline.steps[0]).toHaveProperty('mask')
    expect(copied.document.pipeline.steps.at(-1)).toHaveProperty('mask')

    const moved = await set(documentId, negateId, '--move-mask-from', layerId)
    expect(moved.document.pipeline.steps[0]).not.toHaveProperty('mask')
    const undone = await cli<Doc>('document', 'undo', documentId)
    expect(undone.document.pipeline.steps[0]).toHaveProperty('mask')
  })

  it('refuses a step with no mask, and both flags at once', async () => {
    const { documentId, layerId, negateId } = await negated()

    await expect(
      set(documentId, layerId, '--copy-mask-from', negateId),
    ).rejects.toThrow(/has no mask/)
    await expect(
      set(
        documentId,
        layerId,
        '--copy-mask-from',
        negateId,
        '--move-mask-from',
        negateId,
      ),
    ).rejects.toThrow(/not both/)
  })
})

describe('Color Range on a mask through the CLI (masks decision 13)', () => {
  it('adds a part that shows where the layer is the colour, saved as a library image, as one change undo takes back', async () => {
    const { documentId, layerId, negateId, plain } = await negated()
    await set(documentId, negateId, '--mask', JSON.stringify({ steps: [] }))

    const { document } = await cli<Doc>(
      'document',
      'step',
      'mask-colour-range',
      documentId,
      negateId,
      '--from',
      layerId,
      '--colours',
      '#dd3333',
      '--fuzziness',
      '10',
    )
    const shown = await exported(documentId)

    expect(document.pipeline.steps.at(-1)?.mask).toMatchObject({
      steps: [
        {
          op: 'image',
          mode: 'add',
          strength: 100,
          image: { channel: 'brightness', fit: 'original' },
        },
      ],
    })
    expect(await pixel(shown, 5, 5)).not.toEqual(await pixel(plain, 5, 5))
    const { sources } = await cli<{ sources: Array<{ fileName: string }> }>(
      'source',
      'list',
    )
    expect(
      sources.some(({ fileName }) => fileName === 'colour-range.png'),
    ).toBe(true)
    await cli('document', 'undo', documentId)
    const undone = await cli<Doc>('document', 'show', documentId)
    expect(undone.document.pipeline.steps.at(-1)?.mask).toMatchObject({
      steps: [],
    })
  })

  it('refuses a step with no mask', async () => {
    const { documentId, layerId, negateId } = await negated()

    await expect(
      cli(
        'document',
        'step',
        'mask-colour-range',
        documentId,
        negateId,
        '--from',
        layerId,
        '--colours',
        '#dd3333',
      ),
    ).rejects.toThrow(/no mask/)
  })
})

describe('a mask from transparency through the CLI (masks decision 24)', () => {
  it('gives the layer a mask of its own transparency, as one change that undo takes back', async () => {
    const { documentId, layerId, plain } = await negated()

    const masked = await set(documentId, layerId, '--mask-from-transparency')

    const layer = masked.document.pipeline.steps[0]
    expect(layer?.mask).toMatchObject({
      enabled: true,
      pinned: false,
      steps: [{ op: 'image', image: { channel: 'brightness' } }],
    })
    await cli('document', 'undo', documentId)
    const shown = await cli<Doc>('document', 'show', documentId)
    expect(shown.document.pipeline.steps[0]?.mask).toBeUndefined()
    expect(plain).toBeDefined()
  })

  it('is given on its own', async () => {
    const { documentId, layerId } = await negated()

    await expect(
      set(documentId, layerId, '--mask-from-transparency', '--no-mask'),
    ).rejects.toThrow('Give --mask-from-transparency on its own.')
  })
})
