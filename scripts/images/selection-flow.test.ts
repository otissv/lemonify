// @vitest-environment node
import path from 'node:path'

import sharp from 'sharp'
import { describe, expect, it } from 'vitest'

import { editedSelection } from '../../src/features/painting/selection.ts'

import { cli, flow, makeImage, setUpFlowFolders } from './flow-test-kit.ts'

setUpFlowFolders()

interface SelectedStep {
  id: string
  selection?: { steps: Array<Record<string, unknown>> }
  painting?: { head: string; count: number }
}

type Doc = { document: { id: string; pipeline: { steps: SelectedStep[] } } }

const GREEN_LINE = {
  tool: 'paint',
  colour: '#00ff00',
  brush: { size: 6, hardness: 100, opacity: 100, flow: 100, spacing: 10 },
  points: [
    [4, 10, 1],
    [60, 10, 1],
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

async function exported(documentId: string, name: string): Promise<string> {
  const out = path.join(flow.workDir, name)
  await cli('export', documentId, '--out', out, '--format', 'png')
  return out
}

async function layerDocument(): Promise<{
  documentId: string
  layerId: string
}> {
  const { source } = await cli<{ source: { id: string } }>(
    'source',
    'add',
    await makeImage('base.png'),
  )
  const { document } = await cli<Doc>('document', 'create', source.id)
  return {
    documentId: document.id,
    layerId: document.pipeline.steps[0]?.id ?? '',
  }
}

function selectionOf(doc: Doc): SelectedStep['selection'] {
  return doc.document.pipeline.steps[0]?.selection
}

describe('selecting through the CLI (painting decisions 36, 37 and 41)', () => {
  it('selects a rectangle as one change, keeps painting inside it, and undo takes it back', async () => {
    const { documentId, layerId } = await layerDocument()

    const selected = await cli<Doc>(
      'document',
      'select',
      documentId,
      layerId,
      '--rectangle',
      '30,0,64,48',
    )
    await cli(
      'document',
      'step',
      'paint',
      documentId,
      layerId,
      '--strokes',
      JSON.stringify(GREEN_LINE),
    )

    expect(selectionOf(selected)?.steps).toEqual([
      {
        op: 'shape',
        mode: 'add',
        strength: 100,
        shape: { kind: 'rectangle', from: [30, 0], to: [64, 48] },
      },
    ])
    expect(selectionOf(selected)).toEqual(
      editedSelection(undefined, {
        shape: {
          mode: 'new',
          shape: { kind: 'rectangle', from: [30, 0], to: [64, 48] },
          strength: 100,
        },
      }),
    )
    const painted = await exported(documentId, 'painted.png')
    expect(await pixel(painted, 40, 10)).toEqual([0, 255, 0, 255])
    expect(await pixel(painted, 10, 10)).toEqual([221, 51, 51, 255])

    await cli('document', 'undo', documentId)
    await cli('document', 'undo', documentId)
    const { document } = await cli<Doc>('document', 'show', documentId)
    expect(document.pipeline.steps[0]?.selection).toBeUndefined()
  })

  it('joins shapes by --mode, then inverts, feathers and shrinks in that order', async () => {
    const { documentId, layerId } = await layerDocument()
    await cli(
      'document',
      'select',
      documentId,
      layerId,
      '--ellipse',
      '32,24,20,15',
    )

    const edited = await cli<Doc>(
      'document',
      'select',
      documentId,
      layerId,
      '--rectangle',
      '0,0,32,48',
      '--mode',
      'subtract',
      '--invert',
      '--feather',
      '2',
      '--shrink',
      '1',
    )

    expect(selectionOf(edited)?.steps.slice(1)).toEqual([
      {
        op: 'shape',
        mode: 'subtract',
        strength: 100,
        shape: { kind: 'rectangle', from: [0, 0], to: [32, 48] },
      },
      { op: 'invert' },
      { op: 'feather', radius: 2 },
      { op: 'grow', by: -1 },
    ])
  })

  it('refines the edge as Select and Mask does: smooth, feather, contrast, then shift edge (masks decision 13)', async () => {
    const { documentId, layerId } = await layerDocument()

    const refined = await cli<Doc>(
      'document',
      'select',
      documentId,
      layerId,
      '--rectangle',
      '10,10,50,40',
      '--shift-edge',
      '-20',
      '--contrast',
      '30',
      '--feather',
      '2',
      '--smooth',
      '1.5',
    )

    expect(selectionOf(refined)?.steps.slice(1)).toEqual([
      { op: 'smooth', radius: 1.5 },
      { op: 'feather', radius: 2 },
      { op: 'contrast', amount: 30 },
      { op: 'shift-edge', by: -20 },
    ])
    await expect(
      cli('document', 'select', documentId, layerId, '--contrast', '0'),
    ).rejects.toThrow(/at least 1|too small|>=1/i)
  })

  it("selects by colour with --colour-range, from the layer's own pixels, and refuses --fuzziness without it (masks decision 13)", async () => {
    const { documentId, layerId } = await layerDocument()

    const selected = await cli<Doc>(
      'document',
      'select',
      documentId,
      layerId,
      '--colour-range',
      '#dd3333',
      '--fuzziness',
      '20',
    )

    expect(selectionOf(selected)?.steps).toEqual([
      {
        op: 'shape',
        mode: 'add',
        strength: 100,
        shape: { kind: 'mask', mask: expect.objectContaining({}) },
      },
    ])
    await expect(
      cli('document', 'select', documentId, layerId, '--fuzziness', '20'),
    ).rejects.toThrow('Give --fuzziness with --colour-range only.')
  })

  it('paints the selection in Quick Mask with --paint, each stroke one change, and adds a part with --part (masks decision 13)', async () => {
    const { documentId, layerId } = await layerDocument()
    await cli(
      'document',
      'select',
      documentId,
      layerId,
      '--rectangle',
      '0,0,20,20',
    )
    const white = {
      tool: 'paint',
      colour: '#ffffff',
      brush: { size: 8, hardness: 100, opacity: 100, flow: 100, spacing: 10 },
      points: [
        [40, 30, 1],
        [60, 30, 1],
      ],
    }

    const painted = await cli<Doc>(
      'document',
      'select',
      documentId,
      layerId,
      '--paint',
      JSON.stringify([white, { ...white, colour: '#000000' }]),
    )
    const parted = await cli<Doc>(
      'document',
      'select',
      documentId,
      layerId,
      '--part',
      JSON.stringify({
        op: 'gradient',
        mode: 'subtract',
        strength: 50,
        gradient: { type: 'linear', from: [0, 0], to: [64, 0] },
      }),
    )

    const [loaded] = selectionOf(painted)?.steps ?? []
    expect(loaded).toMatchObject({
      op: 'shape',
      shape: { kind: 'mask', mask: { mask: { painting: { count: 2 } } } },
    })
    expect(JSON.stringify(selectionOf(parted))).toContain('"gradient"')
    await cli('document', 'undo', documentId)
    await cli('document', 'undo', documentId)
    const once = await cli<Doc>('document', 'show', documentId)
    expect(JSON.stringify(selectionOf(once))).toContain('"count":1')
    await expect(
      cli(
        'document',
        'select',
        documentId,
        layerId,
        '--paint',
        JSON.stringify({ ...white, colour: '#ff0000' }),
      ),
    ).rejects.toThrow('A mask is painted in greys only.')
    await expect(
      cli(
        'document',
        'select',
        documentId,
        layerId,
        '--part',
        '{"op":"invert"}',
        '--invert',
      ),
    ).rejects.toThrow('Give --paint or --part on their own.')
  })

  it('joins a shape at the --strength given (masks decision 19)', async () => {
    const { documentId, layerId } = await layerDocument()

    const selected = await cli<Doc>(
      'document',
      'select',
      documentId,
      layerId,
      '--rectangle',
      '30,0,64,48',
      '--strength',
      '40',
    )

    expect(selectionOf(selected)?.steps[0]).toMatchObject({ strength: 40 })
  })

  it("selects with the magic wand from the layer's own pixels, all of the canvas, and nothing", async () => {
    const { documentId, layerId } = await layerDocument()

    const wand = await cli<Doc>(
      'document',
      'select',
      documentId,
      layerId,
      '--wand',
      '5,5',
      '--tolerance',
      '10',
    )
    const all = await cli<Doc>(
      'document',
      'select',
      documentId,
      layerId,
      '--all',
    )
    const none = await cli<Doc>(
      'document',
      'select',
      documentId,
      layerId,
      '--none',
    )

    expect(selectionOf(wand)?.steps[0]).toMatchObject({
      shape: { kind: 'area', area: { top: 0 } },
    })
    expect(selectionOf(all)?.steps[0]).toMatchObject({
      shape: { kind: 'lasso' },
    })
    expect(selectionOf(none)).toBeUndefined()
  })

  it('refuses options that do not go together, and edits with nothing selected, changing nothing', async () => {
    const { documentId, layerId } = await layerDocument()

    for (const [args, message] of [
      [
        ['--rectangle', '0,0,4,4', '--ellipse', '2,2,1,1'],
        'Give one of --rectangle',
      ],
      [['--none', '--invert'], 'Give --none on its own.'],
      [['--grow', '2', '--shrink', '2'], 'Give --grow or --shrink, not both.'],
      [['--tolerance', '4'], 'with --wand only'],
      [['--invert', '--strength', '50'], 'Give --strength with a shape only.'],
      [['--rectangle', '0,0,4,4', '--strength', '101'], 'strength'],
      [['--invert'], 'Select an area first.'],
      [['--rectangle', '0,0,4'], 'Give x1,y1,x2,y2.'],
      [['--wand', '500,5'], 'The magic wand was used off the canvas.'],
    ] as const) {
      await expect(
        cli('document', 'select', documentId, layerId, ...args),
      ).rejects.toThrow(message)
    }
    const { document } = await cli<Doc>('document', 'show', documentId)
    expect(document.pipeline.steps[0]?.selection).toBeUndefined()
  })
})

describe('loading a mask as a selection through the CLI (masks decision 16)', () => {
  const RIGHT = {
    density: 100,
    steps: [
      {
        op: 'gradient',
        mode: 'add',
        gradient: { type: 'linear', from: [56, 0], to: [24, 0] },
      },
    ],
  }

  it('selects what a mask shows, greys included, and painting keeps to it', async () => {
    const { documentId, layerId } = await layerDocument()
    const { document } = await cli<Doc>(
      'document',
      'step',
      'add',
      documentId,
      '--mask-layer',
      '--mask',
      JSON.stringify(RIGHT),
    )
    const maskLayerId = document.pipeline.steps.at(-1)?.id ?? ''

    const loaded = await cli<Doc>(
      'document',
      'select',
      documentId,
      layerId,
      '--load-mask',
      maskLayerId,
    )
    await cli(
      'document',
      'step',
      'paint',
      documentId,
      layerId,
      '--strokes',
      JSON.stringify(GREEN_LINE),
    )
    await cli('document', 'step', 'disable', documentId, maskLayerId)
    const painted = await exported(documentId, 'loaded.png')

    expect(selectionOf(loaded)?.steps[0]).toMatchObject({
      op: 'shape',
      mode: 'add',
      shape: { kind: 'mask', mask: { mask: RIGHT } },
    })
    expect(await pixel(painted, 60, 10)).toEqual([0, 255, 0, 255])
    const halfway = (await pixel(painted, 40, 10))[1] ?? 0
    expect(halfway).toBeGreaterThan(0)
    expect(halfway).toBeLessThan(255)
  })

  it('refuses a step with no mask', async () => {
    const { documentId, layerId } = await layerDocument()

    await expect(
      cli('document', 'select', documentId, layerId, '--load-mask', layerId),
    ).rejects.toThrow(/has no mask/)
  })
})
