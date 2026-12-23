// @vitest-environment node
import { createHash, randomUUID } from 'node:crypto'
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import path from 'node:path'

import sharp from 'sharp'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'

import type { DocumentView } from '@/features/documents/document'
import { asStepMask, REVEAL_ALL } from '@/features/masks/mask'
import type { MaskStep } from '@/features/masks/mask'
import { createPixelLayerStep } from '@/features/pipeline/layer-kinds'
import {
  createMaskLayerStep,
  createSharpStep,
} from '@/features/pipeline/pipeline'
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
import { ColourRangeService } from './colour-range-service'
import { MaskPartPlacer } from './mask-part-placer.ts'
import { DocumentService } from './document-service'
import { UsedItems } from './used-items'

const ANN = { userId: 'ann', name: 'Ann' }
const BEA = { userId: 'bea', name: 'Bea' }
const WIDTH = 40
const HEIGHT = 20
const RED = { colours: ['#ff0000'], fuzziness: 0 }

let root: string
let sources: MemorySourceDao
let documents: DocumentService
let service: ColourRangeService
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
    createdAt: '2026-12-07T00:00:00.000Z',
  })
  return source
}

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
  return (await storedImage(png, ANN, 'halves.png')).id
}

async function documentWith(
  steps: ReadonlyArray<PipelineStep>,
): Promise<DocumentView> {
  let view = await documents.createBlank(
    ANN,
    { width: WIDTH, height: HEIGHT, background: 'transparent' },
    'Color Range',
  )
  for (const [index, step] of steps.entries())
    view = await documents.change(ANN, view.id, view.revision, {
      type: 'add-step',
      step,
      index,
    })
  return view
}

/** The greys of the library image a part reads, by its id. */
async function greysOf(sourceId: string): Promise<Uint8Array> {
  const source = await sources.findById(sourceId)
  if (source === null) throw new Error('No such image.')
  const file = await readFile(path.join(root, source.contentHash))
  const { data } = await sharp(file)
    .extractChannel(0)
    .raw()
    .toBuffer({ resolveWithObject: true })
  return data
}

function imagePart(step: MaskStep) {
  if (step.op !== 'image') throw new Error('Not an image part.')
  return step
}

beforeEach(async () => {
  root = await mkdtemp(path.join(tmpdir(), 'colour-range-'))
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
  service = new ColourRangeService({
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

describe('Color Range in the core, for the website and the CLI alike (masks decision 13)', () => {
  it("selects by colour from the layer's own pixels, as a mask image saved to the library and placed on the layer", async () => {
    const layer = createPixelLayerStep(await halves())
    const view = await documentWith([layer])

    const shape = await service.selectionShape(ANN, view.id, layer.id, RED)

    if (shape.kind !== 'mask') throw new Error('Expected a loaded mask.')
    const [part] = shape.mask.mask.steps
    if (part === undefined) throw new Error('No part.')
    const { image } = imagePart(part)
    expect(image).toMatchObject({
      channel: 'brightness',
      fit: 'original',
      anchor: 'northwest',
      scale: 100,
      rotation: 0,
    })
    expect(uploads).toEqual(['colour-range.png'])
    const greys = await greysOf(image.sourceId)
    expect(greys[0]).toBe(255)
    expect(greys[WIDTH - 1]).toBe(0)
  })

  it("adds a part to a pixel layer's own mask, placed where the layer's pixels are", async () => {
    const layer = {
      ...createPixelLayerStep(await halves()),
      mask: asStepMask(REVEAL_ALL),
    }
    const view = await documentWith([layer])

    const part = await service.maskPart(ANN, view.id, layer.id, {
      fromId: layer.id,
      range: RED,
      join: {
        mode: 'subtract',
        strength: 60,
      },
    })

    expect(part).toMatchObject({
      op: 'image',
      mode: 'subtract',
      strength: 60,
      image: { fit: 'original', anchor: 'northwest', x: 0, y: 0 },
    })
  })

  it('lays the colours of the layer named over the canvas for a mask layer', async () => {
    const layer = createPixelLayerStep(await halves())
    const maskLayer = createMaskLayerStep(REVEAL_ALL)
    const view = await documentWith([layer, maskLayer])

    const part = imagePart(
      await service.maskPart(ANN, view.id, maskLayer.id, {
        fromId: layer.id,
        range: RED,
        join: {
          mode: 'add',
          strength: 100,
        },
      }),
    )

    expect(part.image).toMatchObject({ x: 0, y: 0, fit: 'original' })
    const greys = await greysOf(part.image.sourceId)
    expect(greys).toHaveLength(WIDTH * HEIGHT)
    expect(greys[1]).toBe(255)
    expect(greys[WIDTH - 2]).toBe(0)
  })

  it("refuses a layer's mask read from another layer, a step that is not a pixel layer, a bad range, and another person's document", async () => {
    const first = {
      ...createPixelLayerStep(await halves()),
      mask: asStepMask(REVEAL_ALL),
    }
    const second = createPixelLayerStep(await halves())
    const blur = createSharpStep('blur')
    const view = await documentWith([first, second, blur])

    await expect(
      service.maskPart(ANN, view.id, first.id, {
        fromId: second.id,
        range: RED,
        join: {
          mode: 'add',
          strength: 100,
        },
      }),
    ).rejects.toThrow(ValidationError)
    await expect(
      service.selectionShape(ANN, view.id, blur.id, RED),
    ).rejects.toThrow(ValidationError)
    await expect(
      service.selectionShape(ANN, view.id, first.id, {
        colours: [],
        fuzziness: 0,
      }),
    ).rejects.toThrow('Sample at least one colour.')
    await expect(
      service.selectionShape(BEA, view.id, first.id, RED),
    ).rejects.toThrow(NotFoundError)
    expect(uploads).toEqual([])
  })
})
