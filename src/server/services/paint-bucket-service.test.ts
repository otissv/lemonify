// @vitest-environment node
import { createHash, randomUUID } from 'node:crypto'
import { mkdtemp, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import path from 'node:path'

import sharp from 'sharp'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'

import type { DocumentView } from '@/features/documents/document'
import { BUCKET_OFF_CANVAS } from '@/features/painting/bucket-area'
import { ONLY_PIXEL_LAYERS_PAINT } from '@/features/painting/painting'
import { strokeProblem } from '@/features/painting/stroke'
import type { BucketRequest, Stroke } from '@/features/painting/stroke'
import { createPixelLayerStep } from '@/features/pipeline/layer-kinds'
import { createEmbeddedDocumentStep } from '@/features/pipeline/pipeline'
import type { PixelLayerStep } from '@/features/pipeline/layer-kinds'
import { MemoryDocumentDao } from '../dao/memory/document-dao'
import { MemorySourceDao } from '../dao/memory/source-dao'
import { MemoryStore } from '../dao/memory/store'
import { MemoryWorkflowDao } from '../dao/memory/workflow-dao'
import { NotFoundError, ValidationError } from '../errors'
import { FixedClock, RecordingPublisher, SequenceIds } from '../testing/fakes'
import { FileSourceStore } from '../tools/source-store'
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
  documents = new DocumentService({
    documents: documentDao,
    sources,
    clock: new FixedClock(),
    ids: new SequenceIds('doc'),
    cleanup: { onDocumentDeleted: async () => {} },
    changes: new RecordingPublisher(),
    usedItems: new UsedItems({
      documents: documentDao,
      workflows: new MemoryWorkflowDao(store),
    }),
    strokeByteLimit: Number.MAX_SAFE_INTEGER,
  })
  bucket = new PaintBucketService({
    documents: documentDao,
    sources,
    sourceStore: new FileSourceStore(root),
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
