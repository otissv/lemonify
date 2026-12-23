// @vitest-environment node
import { createHash, randomUUID } from 'node:crypto'
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import path from 'node:path'

import sharp from 'sharp'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'

import { AiToolId } from '@/features/ai/ai-tools'
import { NOTHING_TO_REMOVE } from '@/features/ai/object-area'
import {
  OBJECT_REMOVAL_IMAGE,
  OBJECT_REMOVAL_LAYER_NAME,
} from '@/features/ai/object-removal'
import type { DocumentView } from '@/features/documents/document'
import {
  createPixelLayerStep,
  isPixelLayer,
} from '@/features/pipeline/layer-kinds'
import type { PixelLayerStep } from '@/features/pipeline/layer-kinds'
import { createSharpStep, findStep } from '@/features/pipeline/pipeline'
import type { PipelineStep } from '@/features/pipeline/pipeline'
import { areaBounds, inpaintCrop } from '@/lib/ai/inpaint'
import { defaultInpaintModel } from '@/lib/ai/inpaint-catalogue'
import { AiToolRegistry, objectRemovalEntry } from '../ai/ai-tool-registry'
import { InpaintEngine } from '../ai/inpaint-engine'
import type { InpaintSession } from '../ai/inpaint-engine'
import { MemoryDocumentDao } from '../dao/memory/document-dao'
import { MemoryJobDao } from '../dao/memory/job-dao'
import { MemoryLutDao } from '../dao/memory/lut-dao'
import { MemorySourceDao } from '../dao/memory/source-dao'
import { MemoryStore } from '../dao/memory/store'
import { MemoryWorkflowDao } from '../dao/memory/workflow-dao'
import type { Actor } from '../domain/actor'
import { ValidationError } from '../errors'
import { MemoryLogger } from '../http/logger'
import { AiLayerHandler } from '../jobs/handlers/ai-layer-handler'
import { JobKind, JobState } from '../jobs/job-types'
import type { JobRecord } from '../jobs/job-types'
import { FixedClock, RecordingPublisher, SequenceIds } from '../testing/fakes'
import { testSourceStore } from '../testing/test-source-store'
import { DocumentService } from './document-service'
import { JobService } from './job-service'
import { MaskPartPlacer } from './mask-part-placer.ts'
import { ObjectFills } from './object-fills'
import { ObjectRemovalService } from './object-removal-service'
import { base64Of } from '../handlers/base64.ts'
import { LayerPictureService } from './layer-picture-service.ts'
import { UsedItems } from './used-items'

const ANN = { userId: 'ann', name: 'Ann' }
const BEA = { userId: 'bea', name: 'Bea' }
const MODEL = defaultInpaintModel(AiToolId.ObjectRemoval)
const PLANE = MODEL.input.size * MODEL.input.size
const BLUE = [0, 0, 255]

let root: string
let sources: MemorySourceDao
let documents: DocumentService
let service: ObjectRemovalService
let fills: ObjectFills
let uploads: string[]
let jobDao: MemoryJobDao
let handler: AiLayerHandler
let session: BlueSession

/** A model that paints its whole square blue. */
class BlueSession implements InpaintSession {
  runs = 0
  async run(): Promise<Float32Array> {
    this.runs += 1
    const output = new Float32Array(3 * PLANE)
    for (const [channel, value] of BLUE.entries())
      output.fill(value, channel * PLANE, (channel + 1) * PLANE)
    return output
  }
  async release(): Promise<void> {}
}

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
    createdAt: '2026-12-11T00:00:00.000Z',
  })
  return source
}

async function redPicture(width: number, height: number): Promise<string> {
  const png = await sharp({
    create: { width, height, channels: 4, background: '#ff0000' },
  })
    .png()
    .toBuffer()
  return (await storedImage(png, ANN, 'red.png')).id
}

async function documentWith(
  canvas: { width: number; height: number },
  steps: ReadonlyArray<PipelineStep>,
): Promise<DocumentView> {
  let view = await documents.createBlank(
    ANN,
    { ...canvas, background: 'transparent' },
    'Object removal',
  )
  for (const [index, step] of steps.entries())
    view = await documents.change(ANN, view.id, view.revision, {
      type: 'add-step',
      step,
      index,
    })
  return view
}

async function rgbaOfSource(sourceId: string) {
  const source = await sources.findById(sourceId)
  if (source === null) throw new Error('No such image.')
  return sharp(await readFile(path.join(root, source.contentHash)))
    .ensureAlpha()
    .raw()
    .toBuffer({ resolveWithObject: true })
}

function items(jobs: ReadonlyArray<JobRecord>) {
  return jobs.map((job) => ({
    job,
    context: {
      signal: new AbortController().signal,
      setProgress() {},
      ranOnCpu() {},
    },
  }))
}

async function jobOf(id: string): Promise<JobRecord> {
  const job = await jobDao.findById(id)
  if (job === null) throw new Error('The job was not queued.')
  return job
}

function pixelAt(data: Buffer, width: number, x: number, y: number): number[] {
  const at = (y * width + x) * 4
  return [...data.subarray(at, at + 4)]
}

async function addedLayer(
  documentId: string,
  below: string,
): Promise<PixelLayerStep> {
  const view = await documents.get(ANN, documentId)
  const found = findStep(view.pipeline, below)
  const above = view.pipeline.steps[(found?.index ?? -2) + 1]
  if (above === undefined || !isPixelLayer(above))
    throw new Error('No layer was added above.')
  return above
}

const AREA = {
  strokes: [],
  rectangles: [{ left: 15, top: 12, width: 6, height: 4 }],
}

beforeEach(async () => {
  root = await mkdtemp(path.join(tmpdir(), 'object-removal-'))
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
  const library = {
    async upload(
      actor: Actor,
      body: AsyncIterable<Uint8Array>,
      fileName: string,
    ) {
      const chunks: Uint8Array[] = []
      for await (const chunk of body) chunks.push(chunk)
      uploads.push(fileName)
      return storedImage(Buffer.concat(chunks), actor, fileName)
    },
  }
  const placer = new MaskPartPlacer({
    documents: documentDao,
    sources,
    sourceStore: testSourceStore(root),
    library,
  })
  fills = new ObjectFills({ placer, documents, library })
  jobDao = new MemoryJobDao()
  session = new BlueSession()
  const registry = new AiToolRegistry([
    objectRemovalEntry(
      new InpaintEngine({
        modelsRoot: root,
        device: 'cpu',
        install: async (where, model) => path.join(where, model.file.name),
        createSession: async () => session,
      }),
    ),
  ])
  handler = new AiLayerHandler({
    fills,
    registry,
    workRoot: root,
    logger: new MemoryLogger(),
  })
  service = new ObjectRemovalService({
    fills,
    registry,
    jobs: new JobService({
      jobs: jobDao,
      clock: new FixedClock(),
      ids: new SequenceIds('job'),
      maxWaitingPerUser: 10,
      onQueued() {},
    }),
  })
})

afterEach(async () => {
  await rm(root, { recursive: true, force: true })
})

describe('Object removal (AI tools decisions 16 to 20)', () => {
  it("queues a GPU Job with LaMa and the area as greys of the layer's own pixels", async () => {
    const layer = createPixelLayerStep(await redPicture(40, 20))
    const document = await documentWith({ width: 40, height: 20 }, [layer])
    const queued = await service.queue(ANN, {
      documentId: document.id,
      layerId: layer.id,
      area: AREA,
    })
    expect(queued.kind).toBe(JobKind.AiLayer)
    const job = await jobOf(queued.id)
    expect(job.pool).toBe('gpu')
    expect(job.payload).toMatchObject({
      kind: JobKind.AiLayer,
      documentId: document.id,
      layerId: layer.id,
      tool: AiToolId.ObjectRemoval,
      settings: {
        model: 'lama',
        area: { left: 15, top: 12, width: 6, height: 4 },
      },
    })
  })

  it('adds the fill as a new pixel layer just above, placed as the layer is, opaque only over the area', async () => {
    const layer = {
      ...createPixelLayerStep(await redPicture(40, 20)),
      fit: 'original' as const,
      opacity: 80,
    }
    const document = await documentWith({ width: 60, height: 40 }, [
      layer,
      createSharpStep('blur', { sigma: 1 }),
    ])
    const queued = await service.queue(ANN, {
      documentId: document.id,
      layerId: layer.id,
      area: {
        strokes: [],
        rectangles: [{ left: 20, top: 15, width: 4, height: 3 }],
      },
    })
    const [report] = await handler.run(items([await jobOf(queued.id)]))
    expect(report?.outcome.state).toBe(JobState.Done)
    const added = await addedLayer(document.id, layer.id)
    expect(added).toMatchObject({
      name: OBJECT_REMOVAL_LAYER_NAME,
      fit: 'original',
      opacity: 80,
      anchor: layer.anchor,
    })
    expect(report?.outcome).toMatchObject({
      result: {
        kind: JobKind.AiLayer,
        documentId: document.id,
        layerId: added.id,
      },
    })
    expect(uploads).toEqual([OBJECT_REMOVAL_IMAGE])
    const { data, info } = await rgbaOfSource(added.sourceId ?? '')
    expect([info.width, info.height]).toEqual([40, 20])
    expect(pixelAt(data, 40, 11, 6)).toEqual([...BLUE, 255])
    expect(pixelAt(data, 40, 9, 6)[3]).toBe(0)
    expect(pixelAt(data, 40, 0, 0)[3]).toBe(0)
  })

  it("takes an area image of the layer's pixels from the command line, joined with the rectangles", async () => {
    const layer = createPixelLayerStep(await redPicture(40, 20))
    const document = await documentWith({ width: 40, height: 20 }, [layer])
    const greys = new Uint8Array(40 * 20)
    greys[2 * 40 + 2] = 255
    const mask = await sharp(Buffer.from(greys), {
      raw: { width: 40, height: 20, channels: 1 },
    })
      .png()
      .toBuffer()
    const queued = await service.queue(
      ANN,
      { documentId: document.id, layerId: layer.id, area: AREA },
      mask,
    )
    expect((await jobOf(queued.id)).payload).toMatchObject({
      settings: { area: { left: 2, top: 2, width: 19, height: 14 } },
    })
  })

  it('refuses an area that covers none of the layer, an area image of the wrong size, and a layer that is not a pixel layer', async () => {
    const layer = createPixelLayerStep(await redPicture(40, 20))
    const blur = createSharpStep('blur', { sigma: 1 })
    const document = await documentWith({ width: 40, height: 20 }, [
      layer,
      blur,
    ])
    await expect(
      service.queue(ANN, {
        documentId: document.id,
        layerId: layer.id,
        area: { strokes: [], rectangles: [] },
      }),
    ).rejects.toThrow(NOTHING_TO_REMOVE)
    await expect(
      service.queue(ANN, {
        documentId: document.id,
        layerId: layer.id,
        area: {
          strokes: [],
          rectangles: [{ left: 100, top: 100, width: 5, height: 5 }],
        },
      }),
    ).rejects.toThrow(NOTHING_TO_REMOVE)
    const small = await sharp({
      create: { width: 4, height: 4, channels: 3, background: '#fff' },
    })
      .png()
      .toBuffer()
    await expect(
      service.queue(
        ANN,
        { documentId: document.id, layerId: layer.id, area: AREA },
        small,
      ),
    ).rejects.toThrow(ValidationError)
    await expect(
      service.queue(ANN, {
        documentId: document.id,
        layerId: blur.id,
        area: AREA,
      }),
    ).rejects.toThrow(ValidationError)
    await expect(
      service.queue(ANN, {
        documentId: document.id,
        layerId: layer.id,
        area: AREA,
        model: 'nope',
      }),
    ).rejects.toThrow('There is no model "nope" for Object removal.')
  })

  it("refuses someone else's document", async () => {
    const layer = createPixelLayerStep(await redPicture(40, 20))
    const document = await documentWith({ width: 40, height: 20 }, [layer])
    await expect(
      service.queue(BEA, {
        documentId: document.id,
        layerId: layer.id,
        area: AREA,
      }),
    ).rejects.toThrow()
    await expect(
      new LayerPictureService(fills).picture(BEA, document.id, layer.id),
    ).rejects.toThrow()
  })

  it("gives the browser the layer's own pixels and adds the fill it worked out the same way", async () => {
    const layer = createPixelLayerStep(await redPicture(40, 20))
    const document = await documentWith({ width: 40, height: 20 }, [layer])
    const { picture, left, top } = await new LayerPictureService(fills).picture(
      ANN,
      document.id,
      layer.id,
    )
    expect([left, top]).toEqual([0, 0])
    expect((await sharp(picture).metadata()).width).toBe(40)
    const greys = new Uint8Array(40 * 20)
    for (let y = 12; y < 16; y += 1) greys.fill(255, y * 40 + 15, y * 40 + 21)
    const bounds = areaBounds(greys, 40, 20)
    if (bounds === undefined) throw new Error('No area.')
    const crop = inpaintCrop(bounds, { width: 40, height: 20 }, MODEL.input)
    const fill = await sharp({
      create: {
        width: crop.width,
        height: crop.height,
        channels: 4,
        background: { r: 0, g: 255, b: 0, alpha: 1 },
      },
    })
      .png()
      .toBuffer()
    await service.addFill(ANN, {
      documentId: document.id,
      layerId: layer.id,
      area: AREA,
      fill: base64Of(fill),
    })
    const added = await addedLayer(document.id, layer.id)
    const { data } = await rgbaOfSource(added.sourceId ?? '')
    expect(pixelAt(data, 40, 16, 13)).toEqual([0, 255, 0, 255])
    expect(session.runs).toBe(0)
  })

  it('refuses a fill from the browser that is not the size of the crop', async () => {
    const layer = createPixelLayerStep(await redPicture(40, 20))
    const document = await documentWith({ width: 40, height: 20 }, [layer])
    const wrong = await sharp({
      create: { width: 3, height: 3, channels: 4, background: '#000' },
    })
      .png()
      .toBuffer()
    await expect(
      service.addFill(ANN, {
        documentId: document.id,
        layerId: layer.id,
        area: AREA,
        fill: base64Of(wrong),
      }),
    ).rejects.toThrow(ValidationError)
  })

  it('fails the Job when the layer was deleted before the fill was added', async () => {
    const layer = createPixelLayerStep(await redPicture(40, 20))
    const document = await documentWith({ width: 40, height: 20 }, [layer])
    const queued = await service.queue(ANN, {
      documentId: document.id,
      layerId: layer.id,
      area: AREA,
    })
    const current = await documents.get(ANN, document.id)
    await documents.change(ANN, document.id, current.revision, {
      type: 'remove-step',
      stepId: layer.id,
    })
    const [report] = await handler.run(items([await jobOf(queued.id)]))
    expect(report?.outcome.state).toBe(JobState.Failed)
  })
})
