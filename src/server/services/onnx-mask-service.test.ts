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
import { AiToolId } from '@/features/ai/ai-tools'
import {
  DEPTH_MAP_IMAGE,
  PERSON_SELECTION_IMAGE,
  FACE_SELECTION_IMAGE,
  REMOVE_BACKGROUND_IMAGE,
  SKY_SELECTION_IMAGE,
} from '@/features/ai/onnx-mask'
import { createPixelLayerStep } from '@/features/pipeline/layer-kinds'
import {
  createMaskLayerStep,
  createSharpStep,
} from '@/features/pipeline/pipeline'
import type { PipelineStep } from '@/features/pipeline/pipeline'
import {
  AiToolRegistry,
  depthMapEntry,
  personSelectionEntry,
  faceSelectionEntry,
  removeBackgroundEntry,
  skySelectionEntry,
} from '../ai/ai-tool-registry'
import type { AiBatch, AiEngine, RunningAi } from '../ai/ai-engine'
import { MemoryDocumentDao } from '../dao/memory/document-dao'
import { MemoryJobDao } from '../dao/memory/job-dao'
import { AiMaskHandler } from '../jobs/handlers/ai-mask-handler'
import { JobKind, JobState } from '../jobs/job-types'
import type { JobRecord } from '../jobs/job-types'
import { MemoryLogger } from '../http/logger'
import { MemoryLutDao } from '../dao/memory/lut-dao'
import { MemorySourceDao } from '../dao/memory/source-dao'
import { MemoryStore } from '../dao/memory/store'
import { MemoryWorkflowDao } from '../dao/memory/workflow-dao'
import type { Actor } from '../domain/actor'
import { NotFoundError, ValidationError } from '../errors'
import { FixedClock, RecordingPublisher, SequenceIds } from '../testing/fakes'
import { testSourceStore } from '../testing/test-source-store'
import { JobService } from './job-service'
import { MatteMasks } from './matte-masks'
import { OnnxMaskService } from './onnx-mask-service'
import { MaskPartPlacer } from './mask-part-placer.ts'
import { DocumentService } from './document-service'
import { UsedItems } from './used-items'

const ANN = { userId: 'ann', name: 'Ann' }
const BEA = { userId: 'bea', name: 'Bea' }
const WIDTH = 40
const HEIGHT = 20

let root: string
let sources: MemorySourceDao
let documents: DocumentService
let service: OnnxMaskService
let uploads: string[]
let jobDao: MemoryJobDao
let engine: LeftHalfEngine
let handler: AiMaskHandler
let logger: MemoryLogger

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
    'Remove background',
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

/** An engine that selects the left half of each picture, as a model's matte would. */
class LeftHalfEngine implements AiEngine {
  readonly batches: AiBatch[] = []
  run(batch: AiBatch): RunningAi {
    this.batches.push(batch)
    const work = async () => {
      const done = []
      for (const request of batch.requests) {
        const { width = 0, height = 0 } = await sharp(request.input).metadata()
        const greys = new Uint8Array(width * height)
        for (let index = 0; index < greys.length; index += 1)
          greys[index] = index % width < width / 2 ? 255 : 0
        await sharp(greys, { raw: { width, height, channels: 1 } })
          .toColourspace('b-w')
          .png()
          .toFile(request.output)
        done.push({ id: request.id, width, height })
      }
      return done
    }
    return { result: work(), cancel: () => {} }
  }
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

/** Queues an ONNX mask tool and runs its Job as the GPU worker would. */
async function runTool(request: Parameters<OnnxMaskService['queue']>[1]) {
  const queued = await service.queue(ANN, request)
  const job = await jobDao.findById(queued.id)
  if (job === null) throw new Error('The job was not queued.')
  const [report] = await handler.run(items([job]))
  return { queued, job, report }
}

/** The left half white and the right half black, the matte LeftHalfEngine makes. */
function leftHalf(width: number, height: number): number[] {
  const greys: number[] = []
  for (let index = 0; index < width * height; index += 1)
    greys.push(index % width < width / 2 ? 255 : 0)
  return greys
}

function imagePart(step: MaskStep) {
  if (step.op !== 'image') throw new Error('Not an image part.')
  return step
}

beforeEach(async () => {
  root = await mkdtemp(path.join(tmpdir(), 'onnx-mask-'))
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
  const placer = new MaskPartPlacer({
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
  })
  const mattes = new MatteMasks({ placer, documents })
  jobDao = new MemoryJobDao()
  engine = new LeftHalfEngine()
  const registry = new AiToolRegistry([
    removeBackgroundEntry(engine),
    depthMapEntry(engine),
    skySelectionEntry(engine),
    personSelectionEntry(engine),
    faceSelectionEntry(engine),
  ])
  logger = new MemoryLogger()
  handler = new AiMaskHandler({
    mattes,
    registry,
    workRoot: root,
    logger,
  })
  service = new OnnxMaskService({
    mattes,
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

describe('Remove background', () => {
  it('queues a GPU Job for a pixel layer with BiRefNet lite, the model it starts with', async () => {
    const layer = createPixelLayerStep(await halves())
    const document = await documentWith([layer])
    const queued = await service.queue(ANN, {
      tool: AiToolId.RemoveBackground,
      documentId: document.id,
      stepId: layer.id,
    })
    expect(queued.kind).toBe(JobKind.AiMask)
    expect(queued.documentId).toBe(document.id)
    const job = await jobDao.findById(queued.id)
    expect(job?.pool).toBe('gpu')
    expect(job?.payload).toMatchObject({
      kind: JobKind.AiMask,
      documentId: document.id,
      stepId: layer.id,
      fromId: layer.id,
      tool: AiToolId.RemoveBackground,
      settings: { model: 'birefnet-lite' },
      join: { mode: 'add', strength: 100 },
    })
  })

  it("gives a layer with no mask one that shows only what the model selects, and keeps the layer's pixels (decision 5)", async () => {
    const layer = createPixelLayerStep(await halves())
    const document = await documentWith([layer])
    const { report } = await runTool({
      tool: AiToolId.RemoveBackground,
      documentId: document.id,
      stepId: layer.id,
    })
    expect(report?.outcome.state).toBe(JobState.Done)
    const after = await documents.get(ANN, document.id)
    expect(report?.outcome).toMatchObject({
      result: {
        kind: JobKind.AiMask,
        documentId: document.id,
        revision: after.revision,
      },
    })
    const changed = after.pipeline.steps[0]
    if (changed?.kind !== 'pixel-layer') throw new Error('Not a pixel layer.')
    expect(changed.sourceId).toBe(layer.sourceId)
    expect(changed.mask?.enabled).toBe(true)
    expect(changed.mask?.steps).toHaveLength(1)
    const part = imagePart(changed.mask?.steps[0] as MaskStep)
    expect(part.mode).toBe('add')
    expect([...(await greysOf(part.image.sourceId))]).toEqual(
      leftHalf(WIDTH, HEIGHT),
    )
    expect(uploads).toEqual([REMOVE_BACKGROUND_IMAGE])
  })

  it('adds to a mask the layer has, as one change that undo takes back', async () => {
    const layer = {
      ...createPixelLayerStep(await halves()),
      mask: asStepMask(REVEAL_ALL),
    }
    const document = await documentWith([layer])
    await runTool({
      tool: AiToolId.RemoveBackground,
      documentId: document.id,
      stepId: layer.id,
      mode: 'subtract',
      strength: 50,
    })
    const after = await documents.get(ANN, document.id)
    const changed = after.pipeline.steps[0]
    expect(changed?.mask?.steps).toHaveLength(2)
    expect(changed?.mask?.steps[1]).toMatchObject({
      op: 'image',
      mode: 'subtract',
      strength: 50,
    })
    expect(after.revision).toBe(document.revision + 1)
  })

  it("lays a pixel layer's matte over the canvas for a mask layer", async () => {
    const layer = createPixelLayerStep(await halves())
    const maskLayer = createMaskLayerStep(REVEAL_ALL)
    const document = await documentWith([layer, maskLayer])
    await runTool({
      tool: AiToolId.RemoveBackground,
      documentId: document.id,
      stepId: maskLayer.id,
      fromId: layer.id,
    })
    const after = await documents.get(ANN, document.id)
    const changed = after.pipeline.steps[1]
    if (changed?.kind !== 'mask-layer') throw new Error('Not a mask layer.')
    expect(changed.mask.steps).toHaveLength(REVEAL_ALL.steps.length + 1)
  })

  it("refuses a layer's own mask from another layer, and a step that is not a pixel layer", async () => {
    const one = createPixelLayerStep(await halves())
    const two = createPixelLayerStep(await halves())
    const sharpStep = createSharpStep('negate', {})
    const document = await documentWith([one, two, sharpStep])
    await expect(
      service.queue(ANN, {
        tool: AiToolId.RemoveBackground,
        documentId: document.id,
        stepId: two.id,
        fromId: one.id,
      }),
    ).rejects.toThrow(ValidationError)
    await expect(
      service.queue(ANN, {
        tool: AiToolId.RemoveBackground,
        documentId: document.id,
        stepId: sharpStep.id,
      }),
    ).rejects.toThrow(ValidationError)
  })

  it('refuses a model the catalogue does not have', async () => {
    const layer = createPixelLayerStep(await halves())
    const document = await documentWith([layer])
    await expect(
      service.queue(ANN, {
        tool: AiToolId.RemoveBackground,
        documentId: document.id,
        stepId: layer.id,
        model: 'nope',
      }),
    ).rejects.toThrow(/no model "nope"/)
  })

  it('refuses a model that only runs in the browser (decision 11)', async () => {
    const layer = createPixelLayerStep(await halves())
    const document = await documentWith([layer])
    await expect(
      service.queue(ANN, {
        tool: AiToolId.RemoveBackground,
        documentId: document.id,
        stepId: layer.id,
        model: 'isnet-general-use',
      }),
    ).rejects.toThrow(/no model "isnet-general-use"/)
  })

  it("does not reach another person's document", async () => {
    const layer = createPixelLayerStep(await halves())
    const document = await documentWith([layer])
    await expect(
      service.queue(BEA, {
        tool: AiToolId.RemoveBackground,
        documentId: document.id,
        stepId: layer.id,
      }),
    ).rejects.toThrow(NotFoundError)
  })

  it('fails the Job, and changes nothing, when the layer is gone by the time it runs', async () => {
    const layer = createPixelLayerStep(await halves())
    const document = await documentWith([layer])
    const queued = await service.queue(ANN, {
      tool: AiToolId.RemoveBackground,
      documentId: document.id,
      stepId: layer.id,
    })
    await documents.change(ANN, document.id, document.revision, {
      type: 'remove-step',
      stepId: layer.id,
    })
    const job = await jobDao.findById(queued.id)
    if (job === null) throw new Error('The job was not queued.')
    const [report] = await handler.run(items([job]))
    expect(report?.outcome.state).toBe(JobState.Failed)
    expect(engine.batches).toHaveLength(0)
    expect(logger.lines).toContainEqual(
      expect.objectContaining({
        level: 'error',
        fields: expect.objectContaining({
          jobIds: queued.id,
          detail: expect.any(String),
        }),
      }),
    )
  })

  it('runs Jobs for the same model as one batch, so it loads once', async () => {
    const one = createPixelLayerStep(await halves())
    const two = createPixelLayerStep(await halves())
    const document = await documentWith([one, two])
    const first = await service.queue(ANN, {
      tool: AiToolId.RemoveBackground,
      documentId: document.id,
      stepId: one.id,
    })
    const second = await service.queue(ANN, {
      tool: AiToolId.RemoveBackground,
      documentId: document.id,
      stepId: two.id,
    })
    const jobs: JobRecord[] = []
    for (const { id } of [first, second]) {
      const job = await jobDao.findById(id)
      if (job !== null) jobs.push(job)
    }
    const reports = await handler.run(items(jobs))
    expect(reports.map((report) => report.outcome.state)).toEqual([
      JobState.Done,
      JobState.Done,
    ])
    expect(engine.batches).toHaveLength(1)
    const after = await documents.get(ANN, document.id)
    expect(after.pipeline.steps[0]?.mask?.steps).toHaveLength(1)
    expect(after.pipeline.steps[1]?.mask?.steps).toHaveLength(1)
  })
})

describe('Depth map (AI tools decisions 21 to 23)', () => {
  it('queues a GPU Job with Depth Anything V2 Small, the model it starts with', async () => {
    const layer = createPixelLayerStep(await halves())
    const document = await documentWith([layer])
    const queued = await service.queue(ANN, {
      tool: AiToolId.DepthMap,
      documentId: document.id,
      stepId: layer.id,
    })
    const job = await jobDao.findById(queued.id)
    expect(job?.pool).toBe('gpu')
    expect(job?.payload).toMatchObject({
      kind: JobKind.AiMask,
      tool: AiToolId.DepthMap,
      settings: { model: 'depth-anything-v2-small' },
      join: { mode: 'add', strength: 100 },
    })
  })

  it('adds the depth to the mask as an image part saved as depth-map.png, keeping the pixels (decision 23)', async () => {
    const layer = createPixelLayerStep(await halves())
    const document = await documentWith([layer])
    const { report } = await runTool({
      tool: AiToolId.DepthMap,
      documentId: document.id,
      stepId: layer.id,
    })
    expect(report?.outcome.state).toBe(JobState.Done)
    const after = await documents.get(ANN, document.id)
    const changed = after.pipeline.steps[0]
    if (changed?.kind !== 'pixel-layer') throw new Error('Not a pixel layer.')
    expect(changed.sourceId).toBe(layer.sourceId)
    const part = imagePart(changed.mask?.steps[0] as MaskStep)
    expect([...(await greysOf(part.image.sourceId))]).toEqual(
      leftHalf(WIDTH, HEIGHT),
    )
    expect(uploads).toEqual([DEPTH_MAP_IMAGE])
  })

  it("refuses another tool's model", async () => {
    const layer = createPixelLayerStep(await halves())
    const document = await documentWith([layer])
    await expect(
      service.queue(ANN, {
        tool: AiToolId.DepthMap,
        documentId: document.id,
        stepId: layer.id,
        model: 'birefnet-lite',
      }),
    ).rejects.toThrow(/no model "birefnet-lite" for Depth map/)
  })

  it('keeps Depth map and Remove background Jobs in batches of their own', async () => {
    const one = createPixelLayerStep(await halves())
    const document = await documentWith([one])
    const jobs: JobRecord[] = []
    for (const tool of [
      AiToolId.RemoveBackground,
      AiToolId.DepthMap,
    ] as const) {
      const queued = await service.queue(ANN, {
        tool,
        documentId: document.id,
        stepId: one.id,
      })
      const job = await jobDao.findById(queued.id)
      if (job !== null) jobs.push(job)
    }
    const [removal, depth] = jobs
    if (removal === undefined || depth === undefined)
      throw new Error('The jobs were not queued.')
    expect(removal.payload).not.toMatchObject({
      batchKey: (depth.payload as { batchKey: string }).batchKey,
    })
  })

  it("adds a depth worked out in the browser as the server's would be", async () => {
    const layer = createPixelLayerStep(await halves())
    const document = await documentWith([layer])
    const depth = await sharp(new Uint8Array(leftHalf(WIDTH, HEIGHT)), {
      raw: { width: WIDTH, height: HEIGHT, channels: 1 },
    })
      .png()
      .toBuffer()
    await service.addMatte(
      ANN,
      { tool: AiToolId.DepthMap, documentId: document.id, stepId: layer.id },
      depth,
    )
    expect(uploads).toEqual([DEPTH_MAP_IMAGE])
  })
})

describe('Sky selection (AI tools decisions 31 to 34)', () => {
  it('queues a GPU Job with Sky-Segmentation, the model it starts with', async () => {
    const layer = createPixelLayerStep(await halves())
    const document = await documentWith([layer])
    const queued = await service.queue(ANN, {
      tool: AiToolId.SkySelection,
      documentId: document.id,
      stepId: layer.id,
    })
    const job = await jobDao.findById(queued.id)
    expect(job?.pool).toBe('gpu')
    expect(job?.payload).toMatchObject({
      kind: JobKind.AiMask,
      tool: AiToolId.SkySelection,
      settings: { model: 'sky-segmentation' },
      join: { mode: 'add', strength: 100 },
    })
  })

  it('adds the sky to the mask as an image part saved as sky-selection.png, keeping the pixels (decision 33)', async () => {
    const layer = createPixelLayerStep(await halves())
    const document = await documentWith([layer])
    const { report } = await runTool({
      tool: AiToolId.SkySelection,
      documentId: document.id,
      stepId: layer.id,
    })
    expect(report?.outcome.state).toBe(JobState.Done)
    const after = await documents.get(ANN, document.id)
    const changed = after.pipeline.steps[0]
    if (changed?.kind !== 'pixel-layer') throw new Error('Not a pixel layer.')
    expect(changed.sourceId).toBe(layer.sourceId)
    const part = imagePart(changed.mask?.steps[0] as MaskStep)
    expect([...(await greysOf(part.image.sourceId))]).toEqual(
      leftHalf(WIDTH, HEIGHT),
    )
    expect(uploads).toEqual([SKY_SELECTION_IMAGE])
  })

  it("refuses another tool's model", async () => {
    const layer = createPixelLayerStep(await halves())
    const document = await documentWith([layer])
    await expect(
      service.queue(ANN, {
        tool: AiToolId.SkySelection,
        documentId: document.id,
        stepId: layer.id,
        model: 'depth-anything-v2-small',
      }),
    ).rejects.toThrow(/no model "depth-anything-v2-small" for Sky selection/)
  })

  it("adds a sky worked out in the browser as the server's would be", async () => {
    const layer = createPixelLayerStep(await halves())
    const document = await documentWith([layer])
    const sky = await sharp(new Uint8Array(leftHalf(WIDTH, HEIGHT)), {
      raw: { width: WIDTH, height: HEIGHT, channels: 1 },
    })
      .png()
      .toBuffer()
    await service.addMatte(
      ANN,
      {
        tool: AiToolId.SkySelection,
        documentId: document.id,
        stepId: layer.id,
      },
      sky,
    )
    expect(uploads).toEqual([SKY_SELECTION_IMAGE])
  })
})

describe('Person selection (AI tools decisions 46 to 48)', () => {
  it('queues a GPU Job with BiRefNet portrait, the model it starts with', async () => {
    const layer = createPixelLayerStep(await halves())
    const document = await documentWith([layer])
    const queued = await service.queue(ANN, {
      tool: AiToolId.PersonSelection,
      documentId: document.id,
      stepId: layer.id,
    })
    const job = await jobDao.findById(queued.id)
    expect(job?.pool).toBe('gpu')
    expect(job?.payload).toMatchObject({
      kind: JobKind.AiMask,
      tool: AiToolId.PersonSelection,
      settings: { model: 'birefnet-portrait' },
      join: { mode: 'add', strength: 100 },
    })
  })

  it('adds the people to the mask as an image part saved as person-selection.png, keeping the pixels (decision 47)', async () => {
    const layer = createPixelLayerStep(await halves())
    const document = await documentWith([layer])
    const { report } = await runTool({
      tool: AiToolId.PersonSelection,
      documentId: document.id,
      stepId: layer.id,
    })
    expect(report?.outcome.state).toBe(JobState.Done)
    const after = await documents.get(ANN, document.id)
    const changed = after.pipeline.steps[0]
    if (changed?.kind !== 'pixel-layer') throw new Error('Not a pixel layer.')
    expect(changed.sourceId).toBe(layer.sourceId)
    const part = imagePart(changed.mask?.steps[0] as MaskStep)
    expect([...(await greysOf(part.image.sourceId))]).toEqual(
      leftHalf(WIDTH, HEIGHT),
    )
    expect(uploads).toEqual([PERSON_SELECTION_IMAGE])
  })

  it("refuses another tool's model", async () => {
    const layer = createPixelLayerStep(await halves())
    const document = await documentWith([layer])
    await expect(
      service.queue(ANN, {
        tool: AiToolId.PersonSelection,
        documentId: document.id,
        stepId: layer.id,
        model: 'birefnet-lite',
      }),
    ).rejects.toThrow(/no model "birefnet-lite" for Person selection/)
  })

  it('refuses a selection worked out in a browser, since it runs only on the server (decision 48)', async () => {
    const layer = createPixelLayerStep(await halves())
    const document = await documentWith([layer])
    const people = await sharp(new Uint8Array(leftHalf(WIDTH, HEIGHT)), {
      raw: { width: WIDTH, height: HEIGHT, channels: 1 },
    })
      .png()
      .toBuffer()
    const request = {
      tool: AiToolId.PersonSelection,
      documentId: document.id,
      stepId: layer.id,
    } as const
    await expect(service.addMatte(ANN, request, people)).rejects.toThrow(
      new ValidationError('Person selection runs only on the server.'),
    )
    expect(uploads).toEqual([])
  })
})

describe('Face selection (AI tools decisions 50 to 54)', () => {
  it('queues a GPU Job with YuNet, the model it starts with', async () => {
    const layer = createPixelLayerStep(await halves())
    const document = await documentWith([layer])
    const queued = await service.queue(ANN, {
      tool: AiToolId.FaceSelection,
      documentId: document.id,
      stepId: layer.id,
    })
    const job = await jobDao.findById(queued.id)
    expect(job?.pool).toBe('gpu')
    expect(job?.payload).toMatchObject({
      kind: JobKind.AiMask,
      tool: AiToolId.FaceSelection,
      settings: { model: 'yunet' },
      join: { mode: 'add', strength: 100 },
    })
  })

  it('adds the faces to the mask as an image part saved as face-selection.png, keeping the pixels (decision 52)', async () => {
    const layer = createPixelLayerStep(await halves())
    const document = await documentWith([layer])
    const { report } = await runTool({
      tool: AiToolId.FaceSelection,
      documentId: document.id,
      stepId: layer.id,
    })
    expect(report?.outcome.state).toBe(JobState.Done)
    const after = await documents.get(ANN, document.id)
    const changed = after.pipeline.steps[0]
    if (changed?.kind !== 'pixel-layer') throw new Error('Not a pixel layer.')
    expect(changed.sourceId).toBe(layer.sourceId)
    expect(uploads).toEqual([FACE_SELECTION_IMAGE])
  })

  it('takes faces worked out in a browser, saved the same way (decision 54)', async () => {
    const layer = createPixelLayerStep(await halves())
    const document = await documentWith([layer])
    const faces = await sharp(new Uint8Array(leftHalf(WIDTH, HEIGHT)), {
      raw: { width: WIDTH, height: HEIGHT, channels: 1 },
    })
      .png()
      .toBuffer()
    await service.addMatte(
      ANN,
      {
        tool: AiToolId.FaceSelection,
        documentId: document.id,
        stepId: layer.id,
      },
      faces,
    )
    expect(uploads).toEqual([FACE_SELECTION_IMAGE])
  })
})

describe('Remove background worked out in the browser (decision 7)', () => {
  it("gives the browser the layer's own pixels", async () => {
    const layer = createPixelLayerStep(await halves())
    const document = await documentWith([layer])
    const picture = await service.layerPicture(ANN, document.id, layer.id)
    const { info } = await sharp(picture)
      .raw()
      .toBuffer({ resolveWithObject: true })
    expect([info.width, info.height, info.channels]).toEqual([WIDTH, HEIGHT, 4])
  })

  it("adds the browser's matte to the mask as the server's would be", async () => {
    const layer = createPixelLayerStep(await halves())
    const document = await documentWith([layer])
    const matte = await sharp(new Uint8Array(leftHalf(WIDTH, HEIGHT)), {
      raw: { width: WIDTH, height: HEIGHT, channels: 1 },
    })
      .png()
      .toBuffer()
    const after = await service.addMatte(
      ANN,
      {
        tool: AiToolId.RemoveBackground,
        documentId: document.id,
        stepId: layer.id,
      },
      matte,
    )
    const part = imagePart(after.pipeline.steps[0]?.mask?.steps[0] as MaskStep)
    expect([...(await greysOf(part.image.sourceId))]).toEqual(
      leftHalf(WIDTH, HEIGHT),
    )
  })

  it("refuses a matte that is not the size of the layer's pixels", async () => {
    const layer = createPixelLayerStep(await halves())
    const document = await documentWith([layer])
    const matte = await sharp({
      create: { width: 3, height: 3, channels: 3, background: '#fff' },
    })
      .png()
      .toBuffer()
    await expect(
      service.addMatte(
        ANN,
        {
          tool: AiToolId.RemoveBackground,
          documentId: document.id,
          stepId: layer.id,
        },
        matte,
      ),
    ).rejects.toThrow(ValidationError)
  })
})
