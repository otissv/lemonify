// @vitest-environment node
import { createHash, randomUUID } from 'node:crypto'
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import path from 'node:path'

import sharp from 'sharp'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'

import type { DocumentView } from '@/features/documents/document'
import { asStepMask, maskOf, REVEAL_ALL } from '@/features/masks/mask'
import type { StepMask } from '@/features/masks/mask'
import type { Selection } from '@/features/painting/selection'
import type { Stroke } from '@/features/painting/stroke'
import { createPixelLayerStep } from '@/features/pipeline/layer-kinds'
import { createSharpStep } from '@/features/pipeline/pipeline'
import type { PipelineStep } from '@/features/pipeline/pipeline'
import { MemoryDocumentDao } from '../dao/memory/document-dao'
import { MemoryLutDao } from '../dao/memory/lut-dao'
import { MemorySourceDao } from '../dao/memory/source-dao'
import { MemoryStore } from '../dao/memory/store'
import { MemoryWorkflowDao } from '../dao/memory/workflow-dao'
import type { Actor } from '../domain/actor'
import { NotFoundError, ValidationError } from '../errors'
import { FixedClock, RecordingPublisher, SequenceIds } from '../testing/fakes'
import { testSourceStore } from '../testing/test-source-store'
import { DocumentService } from './document-service'
import { MaskPartPlacer } from './mask-part-placer.ts'
import { TransparencyMaskService } from './transparency-mask-service'
import { UsedItems } from './used-items'

const ANN = { userId: 'ann', name: 'Ann' }
const BEA = { userId: 'bea', name: 'Bea' }
const WIDTH = 30
const HEIGHT = 10

let root: string
let sources: MemorySourceDao
let documents: DocumentService
let service: TransparencyMaskService
let uploads: string[]

async function storedImage(png: Buffer, owner: Actor, fileName: string) {
  const contentHash = createHash('sha256').update(png).digest('hex')
  await writeFile(path.join(root, contentHash), png)
  const { width = 0, height = 0 } = await sharp(png).metadata()
  const { source } = await sources.insert({
    id: randomUUID(),
    ownerId: owner.userId,
    contentHash,
    fileName,
    mediaType: 'image/png',
    bytes: png.length,
    width,
    height,
    createdAt: '2026-12-10T00:00:00.000Z',
  })
  return source
}

/** Red in three equal bands: opaque, half see-through and clear. */
async function bands(): Promise<string> {
  const data = Buffer.alloc(WIDTH * HEIGHT * 4)
  for (let index = 0; index < WIDTH * HEIGHT; index += 1) {
    const band = Math.floor((index % WIDTH) / (WIDTH / 3))
    data.set([255, 0, 0, [255, 128, 0][band] ?? 0], index * 4)
  }
  const png = await sharp(data, {
    raw: { width: WIDTH, height: HEIGHT, channels: 4 },
  })
    .png()
    .toBuffer()
  return (await storedImage(png, ANN, 'bands.png')).id
}

async function documentWith(
  steps: ReadonlyArray<PipelineStep>,
): Promise<DocumentView> {
  let view = await documents.createBlank(
    ANN,
    { width: WIDTH, height: HEIGHT, background: 'transparent' },
    'Transparency',
  )
  for (const [index, step] of steps.entries())
    view = await documents.change(ANN, view.id, view.revision, {
      type: 'add-step',
      step,
      index,
    })
  return view
}

/** The greys of the library image the mask's one part reads. */
async function greysOf(mask: StepMask): Promise<Uint8Array> {
  const [part] = mask.steps
  if (part?.op !== 'image') throw new Error('Not an image part.')
  const source = await sources.findById(part.image.sourceId)
  if (source === null) throw new Error('No such image.')
  const file = await readFile(path.join(root, source.contentHash))
  return sharp(file).extractChannel(0).raw().toBuffer()
}

beforeEach(async () => {
  root = await mkdtemp(path.join(tmpdir(), 'transparency-mask-'))
  const store = new MemoryStore()
  sources = new MemorySourceDao(store)
  const documentDao = new MemoryDocumentDao(store)
  documents = new DocumentService({
    luts: new MemoryLutDao(store),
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
    depthByteLimit: Number.MAX_SAFE_INTEGER,
  })
  uploads = []
  service = new TransparencyMaskService({
    placer: new MaskPartPlacer({
      documents: documentDao,
      sources,
      sourceStore: testSourceStore(root),
      library: {
        async upload(actor, body, fileName) {
          const chunks: Uint8Array[] = []
          for await (const chunk of body) chunks.push(chunk)
          uploads.push(fileName)
          return storedImage(Buffer.concat(chunks), actor, fileName)
        },
      },
    }),
  })
})

afterEach(async () => {
  await rm(root, { recursive: true, force: true })
})

describe('a mask from transparency (masks decision 24)', () => {
  it("shows the layer as far as its pixels are opaque, in the layer's own coordinates", async () => {
    const layer = createPixelLayerStep(await bands())
    const view = await documentWith([layer])

    const mask = await service.mask(ANN, view.id, layer.id)

    expect(mask).toMatchObject({ density: 100, enabled: true, pinned: false })
    expect(mask.steps).toHaveLength(1)
    expect(mask.steps[0]).toMatchObject({
      op: 'image',
      mode: 'add',
      strength: 100,
      image: { channel: 'brightness', fit: 'original', scale: 100, x: 0, y: 0 },
    })
    expect(uploads).toEqual(['transparency.png'])
    const greys = await greysOf(mask)
    expect([greys[0], greys[WIDTH / 2], greys[WIDTH - 1]]).toEqual([
      255, 128, 0,
    ])
  })

  it('reads the painting on the layer as well as its image', async () => {
    const layer = createPixelLayerStep(await bands())
    const view = await documentWith([layer])
    const square = (from: number): Stroke['clip'] => [
      [from, 0],
      [WIDTH, 0],
      [WIDTH, HEIGHT],
      [from, HEIGHT],
    ]
    await documents.change(ANN, view.id, view.revision, {
      type: 'add-stroke',
      stepId: layer.id,
      stroke: {
        id: randomUUID(),
        tool: 'fill',
        colour: '#00ff00',
        opacity: 100,
        outline: square((WIDTH * 2) / 3),
        clip: square(0),
      },
    })

    const greys = await greysOf(await service.mask(ANN, view.id, layer.id))

    expect([greys[0], greys[WIDTH / 2], greys[WIDTH - 1]]).toEqual([
      255, 128, 255,
    ])
  })

  it('reads a painting made inside a selection that an image makes, as Color Range does', async () => {
    const layer = createPixelLayerStep(await bands())
    const view = await documentWith([layer])
    const mask = maskOf(await service.mask(ANN, view.id, layer.id))
    const selection: Selection = {
      steps: [
        {
          op: 'shape',
          mode: 'add',
          strength: 100,
          shape: {
            kind: 'mask',
            mask: { mask, canvas: { width: WIDTH, height: HEIGHT } },
          },
        },
      ],
    }
    const selected = await documents.change(ANN, view.id, view.revision, {
      type: 'set-selection',
      stepId: layer.id,
      selection,
    })
    const everywhere: Stroke['clip'] = [
      [0, 0],
      [WIDTH, 0],
      [WIDTH, HEIGHT],
      [0, HEIGHT],
    ]
    await documents.change(ANN, view.id, selected.revision, {
      type: 'add-stroke',
      stepId: layer.id,
      stroke: {
        id: randomUUID(),
        tool: 'fill',
        colour: '#00ff00',
        opacity: 100,
        outline: everywhere,
        clip: everywhere,
        selection,
      },
    })

    const greys = await greysOf(await service.mask(ANN, view.id, layer.id))

    expect([greys[0], greys[WIDTH - 1]]).toEqual([255, 0])
    expect(greys[WIDTH / 2]).toBeGreaterThan(128)
  })

  it('is saved as one change, which undo takes back', async () => {
    const layer = createPixelLayerStep(await bands())
    const view = await documentWith([layer])
    const mask = await service.mask(ANN, view.id, layer.id)

    const saved = await documents.change(ANN, view.id, view.revision, {
      type: 'set-mask',
      stepId: layer.id,
      mask,
    })
    const undone = await documents.undo(ANN, view.id, saved.revision)

    expect(saved.revision).toBe(view.revision + 1)
    expect(saved.pipeline.steps[0]).toMatchObject({
      sourceId: layer.sourceId,
      mask,
    })
    expect(undone.pipeline).toEqual(view.pipeline)
  })

  it('changes nothing in the document itself', async () => {
    const layer = createPixelLayerStep(await bands())
    const view = await documentWith([layer])

    await service.mask(ANN, view.id, layer.id)

    expect(await documents.get(ANN, view.id)).toEqual(view)
  })

  it('is refused for a step that is not a pixel layer, before anything is saved', async () => {
    const step = createSharpStep('negate')
    const view = await documentWith([step])

    await expect(service.mask(ANN, view.id, step.id)).rejects.toThrow(
      'Only a pixel layer has transparency to make a mask from.',
    )
    expect(uploads).toEqual([])
  })

  it('is made for a layer that has a mask already, which the caller replaces (masks decision 26)', async () => {
    const layer = {
      ...createPixelLayerStep(await bands()),
      mask: asStepMask(REVEAL_ALL),
    }
    const view = await documentWith([layer])

    const mask = await service.mask(ANN, view.id, layer.id)

    expect(mask.steps).toHaveLength(1)
    expect(uploads).toEqual(['transparency.png'])
  })

  it('is refused for a layer with no image and no painting', async () => {
    const layer = createPixelLayerStep()
    const view = await documentWith([layer])

    await expect(service.mask(ANN, view.id, layer.id)).rejects.toThrow(
      ValidationError,
    )
    expect(uploads).toEqual([])
  })

  it('is refused for a step that is not there, and for another owner', async () => {
    const view = await documentWith([createPixelLayerStep(await bands())])

    await expect(service.mask(ANN, view.id, 'nope')).rejects.toThrow(
      ValidationError,
    )
    await expect(service.mask(BEA, view.id, 'nope')).rejects.toThrow(
      NotFoundError,
    )
  })
})
