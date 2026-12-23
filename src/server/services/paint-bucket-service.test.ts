// @vitest-environment node
import { createHash, randomUUID } from 'node:crypto'
import { mkdtemp, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import path from 'node:path'

import sharp from 'sharp'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'

import type { DocumentView } from '@/features/documents/document'
import {
  BUCKET_OFF_CANVAS,
  WAND_OFF_CANVAS,
} from '@/features/painting/bucket-area'
import {
  quickMaskOf,
  quickMaskSelection,
  withQuickMaskStroke,
} from '@/features/masks/quick-mask'
import type { Selection } from '@/features/painting/selection'
import { ONLY_PIXEL_LAYERS_PAINT } from '@/features/painting/painting'
import { strokeProblem } from '@/features/painting/stroke'
import type {
  BucketRequest,
  Stroke,
  WandRequest,
} from '@/features/painting/stroke'
import { createPixelLayerStep } from '@/features/pipeline/layer-kinds'
import { createEmbeddedDocumentStep } from '@/features/pipeline/pipeline'
import type { PixelLayerStep } from '@/features/pipeline/layer-kinds'
import { MemoryDocumentDao } from '../dao/memory/document-dao'
import { MemoryLutDao } from '../dao/memory/lut-dao'
import { MemorySourceDao } from '../dao/memory/source-dao'
import { MemoryStore } from '../dao/memory/store'
import { MemoryWorkflowDao } from '../dao/memory/workflow-dao'
import { NotFoundError, ValidationError } from '../errors'
import { FixedClock, RecordingPublisher, SequenceIds } from '../testing/fakes'
import { testSourceStore } from '../testing/test-source-store'
import { DocumentService } from './document-service'
import { PaintBucketService } from './paint-bucket-service'
import { UsedItems } from './used-items'

const ANN = { userId: 'ann', name: 'Ann' }
const BEA = { userId: 'bea', name: 'Bea' }
const WIDTH = 40
const HEIGHT = 20

let root: string
let store: MemoryStore
let sources: MemorySourceDao
let documents: DocumentService
let bucket: PaintBucketService
let published: RecordingPublisher

/** A picture red on its left half and blue on its right, stored as one of Ann's images. */
async function halves(): Promise<string> {
  const png = await sharp({
    create: {
      width: WIDTH,
      height: HEIGHT,
      channels: 4,
      background: '#0000ff',
    },
  })
    .composite([
      {
        input: {
          create: {
            width: WIDTH / 2,
            height: HEIGHT,
            channels: 4,
            background: '#ff0000',
          },
        },
        left: 0,
        top: 0,
      },
    ])
    .png()
    .toBuffer()
  const contentHash = createHash('sha256').update(png).digest('hex')
  await writeFile(path.join(root, contentHash), png)
  const id = randomUUID()
  await sources.insert({
    id,
    ownerId: ANN.userId,
    contentHash,
    fileName: 'halves.png',
    mediaType: 'image/png',
    bytes: png.length,
    width: WIDTH,
    height: HEIGHT,
    createdAt: '2026-12-06T00:00:00.000Z',
  })
  return id
}

async function documentWith(layer: PixelLayerStep): Promise<DocumentView> {
  const view = await documents.createBlank(
    ANN,
    { width: WIDTH, height: HEIGHT, background: 'transparent' },
    'Bucket',
  )
  return documents.change(ANN, view.id, view.revision, {
    type: 'add-step',
    step: layer,
    index: 0,
  })
}

function request(changes: Partial<BucketRequest> = {}): BucketRequest {
  return {
    id: randomUUID(),
    colour: '#00ff00',
    opacity: 100,
    at: [2, 2],
    tolerance: 0,
    contiguous: true,
    ...changes,
  }
}

const CANVAS_CLIP: Stroke['clip'] = [
  [0, 0],
  [WIDTH, 0],
  [WIDTH, HEIGHT],
  [0, HEIGHT],
]

function rowsOf(count: number, row: number[]): number[][] {
  return Array.from({ length: count }, () => [...row])
}

beforeEach(async () => {
  root = await mkdtemp(path.join(tmpdir(), 'bucket-'))
  store = new MemoryStore()
  sources = new MemorySourceDao(store)
  const documentDao = new MemoryDocumentDao(store)
  published = new RecordingPublisher()
  documents = new DocumentService({
    luts: new MemoryLutDao(store),
    documents: documentDao,
    sources,
    clock: new FixedClock(),
    ids: new SequenceIds('doc'),
    cleanup: { onDocumentDeleted: async () => {} },
    changes: published,
    usedItems: new UsedItems({
      documents: documentDao,
      workflows: new MemoryWorkflowDao(store),
    }),
    strokeByteLimit: Number.MAX_SAFE_INTEGER,
    depthByteLimit: Number.MAX_SAFE_INTEGER,
  })
  bucket = new PaintBucketService({
    documents: documentDao,
    sources,
    sourceStore: testSourceStore(root),
  })
})

afterEach(async () => {
  await rm(root, { recursive: true, force: true })
})

describe('the paint bucket (painting decisions 35 and 40)', () => {
  it("finds the area from the layer's own pixels and makes a stroke that can be saved", async () => {
    const layer = createPixelLayerStep(await halves())
    const view = await documentWith(layer)

    const stroke = await bucket.stroke(ANN, view.id, layer.id, request())

    expect(stroke).toMatchObject({
      tool: 'bucket',
      colour: '#00ff00',
      opacity: 100,
      at: [2, 2],
      tolerance: 0,
      contiguous: true,
      clip: CANVAS_CLIP,
      area: { top: 0, rows: rowsOf(HEIGHT, [0, WIDTH / 2]) },
    })
    expect(strokeProblem(stroke)).toBeUndefined()
    const saved = await documents.change(ANN, view.id, view.revision, {
      type: 'add-stroke',
      stepId: layer.id,
      stroke,
    })
    expect(saved.revision).toBe(view.revision + 1)
  })

  it('reads the painting on the layer as well as its image', async () => {
    const layer = createPixelLayerStep(await halves())
    const view = await documentWith(layer)
    const painted = await documents.change(ANN, view.id, view.revision, {
      type: 'add-stroke',
      stepId: layer.id,
      stroke: {
        id: randomUUID(),
        tool: 'fill',
        colour: '#ffffff',
        opacity: 100,
        outline: [
          [5, 0],
          [10, 0],
          [10, HEIGHT],
          [5, HEIGHT],
        ],
        clip: CANVAS_CLIP,
      },
    })

    const joined = await bucket.stroke(ANN, painted.id, layer.id, request())
    const similar = await bucket.stroke(
      ANN,
      painted.id,
      layer.id,
      request({ contiguous: false }),
    )

    expect(joined.area).toEqual({ top: 0, rows: rowsOf(HEIGHT, [0, 5]) })
    expect(similar.area).toEqual({
      top: 0,
      rows: rowsOf(HEIGHT, [0, 5, 10, WIDTH / 2]),
    })
  })

  it('fills the whole canvas on a layer with nothing on it', async () => {
    const layer = createPixelLayerStep()
    const view = await documentWith(layer)

    const stroke = await bucket.stroke(ANN, view.id, layer.id, request())

    expect(stroke.area).toEqual({ top: 0, rows: rowsOf(HEIGHT, [0, WIDTH]) })
  })

  it('refuses a point off the canvas', async () => {
    const layer = createPixelLayerStep(await halves())
    const view = await documentWith(layer)

    const used = bucket.stroke(
      ANN,
      view.id,
      layer.id,
      request({ at: [WIDTH, 2] }),
    )

    await expect(used).rejects.toThrow(ValidationError)
    await expect(used).rejects.toThrow(BUCKET_OFF_CANVAS)
  })

  it('refuses a request it cannot save, naming the field', async () => {
    const layer = createPixelLayerStep()
    const view = await documentWith(layer)

    await expect(
      bucket.stroke(ANN, view.id, layer.id, request({ tolerance: 300 })),
    ).rejects.toThrow(/^tolerance: /)
  })

  it('fills only pixel layers', async () => {
    const layer = createPixelLayerStep()
    const view = await documentWith(layer)

    await expect(
      bucket.stroke(ANN, view.id, 'no-such-step', request()),
    ).rejects.toThrow('That step is not in the pipeline.')
    const embedded = createEmbeddedDocumentStep([])
    const withEmbedded = await documents.change(ANN, view.id, view.revision, {
      type: 'add-step',
      step: embedded,
      index: 0,
    })
    await expect(
      bucket.stroke(ANN, withEmbedded.id, embedded.id, request()),
    ).rejects.toThrow(ONLY_PIXEL_LAYERS_PAINT)
  })

  it("never reads another person's document", async () => {
    const layer = createPixelLayerStep()
    const view = await documentWith(layer)

    await expect(
      bucket.stroke(BEA, view.id, layer.id, request()),
    ).rejects.toThrow(NotFoundError)
  })
})

describe('PaintBucketService under a selection and for the magic wand (painting decisions 37 and 41)', () => {
  const SELECTION: Selection = {
    steps: [
      {
        op: 'shape',
        mode: 'add',
        strength: 100,
        shape: { kind: 'rectangle', from: [0, 0], to: [10, 10] },
      },
    ],
  }

  it("makes the bucket stroke under the layer's selection, which the change then takes", async () => {
    const layer = createPixelLayerStep(await halves())
    const view = await documentWith(layer)
    const selected = await documents.change(ANN, view.id, view.revision, {
      type: 'set-selection',
      stepId: layer.id,
      selection: SELECTION,
    })

    const stroke = await bucket.stroke(ANN, view.id, layer.id, request())
    const painted = await documents.change(ANN, view.id, selected.revision, {
      type: 'add-stroke',
      stepId: layer.id,
      stroke,
    })

    expect(stroke.selection).toEqual(SELECTION)
    expect(painted.revision).toBeGreaterThan(selected.revision)
  })

  it('saves the selection in the document, tells open tabs, and undo takes it back (decision 36)', async () => {
    const layer = createPixelLayerStep()
    const view = await documentWith(layer)
    published.clear()

    const selected = await documents.change(ANN, view.id, view.revision, {
      type: 'set-selection',
      stepId: layer.id,
      selection: SELECTION,
    })
    const reloaded = await documents.get(ANN, view.id)
    const undone = await documents.undo(ANN, view.id, selected.revision)

    expect(reloaded.pipeline.steps[0]).toMatchObject({ selection: SELECTION })
    expect(published.eventsFor(ANN.userId).length).toBeGreaterThan(0)
    expect(undone.pipeline.steps[0]).not.toHaveProperty('selection')
  })

  it('saves a quick mask painted with the brush, whose strokes the selection carries itself (masks decision 13)', async () => {
    const layer = createPixelLayerStep()
    const view = await documentWith(layer)
    const clip: Stroke['clip'] = [
      [0, 0],
      [WIDTH, 0],
      [WIDTH, HEIGHT],
      [0, HEIGHT],
    ]
    const painted = withQuickMaskStroke(
      quickMaskOf(SELECTION, clip, { width: WIDTH, height: HEIGHT }),
      {
        id: randomUUID(),
        tool: 'paint',
        colour: '#ffffff',
        brush: { size: 4, hardness: 100, opacity: 100, flow: 100, spacing: 10 },
        points: [
          [20, 15, 1],
          [30, 15, 1],
        ],
        clip,
      },
    )

    const selected = await documents.change(ANN, view.id, view.revision, {
      type: 'set-selection',
      stepId: layer.id,
      selection: quickMaskSelection(painted),
    })

    expect(selected.pipeline.steps[0]).toMatchObject({
      selection: quickMaskSelection(painted),
    })
  })

  it('finds the area the magic wand selects as the bucket finds the one it fills', async () => {
    const layer = createPixelLayerStep(await halves())
    const view = await documentWith(layer)
    const wand: WandRequest = { at: [2, 2], tolerance: 0, contiguous: true }

    const area = await bucket.selectArea(ANN, view.id, layer.id, wand)
    const stroke = await bucket.stroke(ANN, view.id, layer.id, request(wand))

    expect(area).toEqual(stroke.area)
  })

  it("refuses the magic wand off the canvas in its own words, and on what is not a pixel layer or not Ann's", async () => {
    const layer = createPixelLayerStep(await halves())
    const view = await documentWith(layer)
    const wand: WandRequest = { at: [WIDTH, 2], tolerance: 0, contiguous: true }

    const used = bucket.selectArea(ANN, view.id, layer.id, wand)
    await expect(used).rejects.toThrow(ValidationError)
    await expect(used).rejects.toThrow(WAND_OFF_CANVAS)
    await expect(
      bucket.selectArea(ANN, view.id, 'no-such-step', { ...wand, at: [2, 2] }),
    ).rejects.toThrow('That step is not in the pipeline.')
    await expect(
      bucket.selectArea(BEA, view.id, layer.id, { ...wand, at: [2, 2] }),
    ).rejects.toThrow(NotFoundError)
    await expect(
      bucket.selectArea(ANN, view.id, layer.id, { ...wand, tolerance: -1 }),
    ).rejects.toThrow(/^tolerance: /)
  })
})
