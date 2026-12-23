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
import { CLICK_SELECT_IMAGE } from '@/features/ai/click-select'
import { createPixelLayerStep } from '@/features/pipeline/layer-kinds'
import {
  createMaskLayerStep,
  createSharpStep,
} from '@/features/pipeline/pipeline'
import type { PipelineStep } from '@/features/pipeline/pipeline'
import { AiToolRegistry, clickSelectEntry } from '../ai/ai-tool-registry'
import type { AiBatch, AiEngine, RunningAi } from '../ai/ai-engine'
import { MemoryDocumentDao } from '../dao/memory/document-dao'
import { MemoryJobDao } from '../dao/memory/job-dao'
import { AiMaskHandler } from '../jobs/handlers/ai-mask-handler'
import { AiMaskPreviewHandler } from '../jobs/handlers/ai-mask-preview-handler'
import { JobKind, JobState } from '../jobs/job-types'
import type { JobRecord } from '../jobs/job-types'
import { MemoryLogger } from '../http/logger'
import { MemoryLutDao } from '../dao/memory/lut-dao'
import { MemorySourceDao } from '../dao/memory/source-dao'
import { MemoryStore } from '../dao/memory/store'
import { MemoryWorkflowDao } from '../dao/memory/workflow-dao'
import type { Actor } from '../domain/actor'
import { ValidationError } from '../errors'
import { FixedClock, RecordingPublisher, SequenceIds } from '../testing/fakes'
import { FileRenderStore, RenderKind } from '../tools/render-store'
import { testSourceStore } from '../testing/test-source-store'
import { ClickSelectService } from './click-select-service'
import { DocumentService } from './document-service'
import { JobService } from './job-service'
import { MaskPartPlacer } from './mask-part-placer.ts'
import { MatteMasks } from './matte-masks'
import { UsedItems } from './used-items'

const ANN = { userId: 'ann', name: 'Ann' }
const BEA = { userId: 'bea', name: 'Bea' }
const WIDTH = 40
const HEIGHT = 20
const CLICK = { points: [{ x: 5, y: 5, include: true }] }

let root: string
let sources: MemorySourceDao
let documents: DocumentService
let service: ClickSelectService
let uploads: string[]
let jobDao: MemoryJobDao
let engine: LeftHalfEngine
let handler: AiMaskHandler
let previews: AiMaskPreviewHandler
let renders: FileRenderStore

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

async function picture(): Promise<string> {
  const png = await sharp({
    create: {
      width: WIDTH,
      height: HEIGHT,
      channels: 4,
      background: '#ff0000',
    },
  })
    .png()
    .toBuffer()
  return (await storedImage(png, ANN, 'red.png')).id
}

async function documentWith(
  steps: ReadonlyArray<PipelineStep>,
): Promise<DocumentView> {
  let view = await documents.createBlank(
    ANN,
    { width: WIDTH, height: HEIGHT, background: 'transparent' },
    'Click to select',
  )
  for (const [index, step] of steps.entries())
    view = await documents.change(ANN, view.id, view.revision, {
      type: 'add-step',
      step,
      index,
    })
  return view
}

async function greysOfSource(sourceId: string): Promise<Uint8Array> {
  const source = await sources.findById(sourceId)
  if (source === null) throw new Error('No such image.')
  const file = await readFile(path.join(root, source.contentHash))
  return (
    await sharp(file)
      .extractChannel(0)
      .raw()
      .toBuffer({ resolveWithObject: true })
  ).data
}

/** An engine that selects the left half of each picture, as the model would select an object. */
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

function leftHalf(width: number, height: number): number[] {
  const greys: number[] = []
  for (let index = 0; index < width * height; index += 1)
    greys.push(index % width < width / 2 ? 255 : 0)
  return greys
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

beforeEach(async () => {
  root = await mkdtemp(path.join(tmpdir(), 'click-select-'))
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
  const registry = new AiToolRegistry([clickSelectEntry(engine)])
  const logger = new MemoryLogger()
  handler = new AiMaskHandler({ mattes, registry, workRoot: root, logger })
  renders = new FileRenderStore(
    path.join(root, 'renders'),
    Number.MAX_SAFE_INTEGER,
  )
  previews = new AiMaskPreviewHandler({
    mattes,
    registry,
    renders,
    workRoot: root,
    logger,
  })
  service = new ClickSelectService({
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

describe('Click to select', () => {
  it('queues a GPU Job with SAM 2.1 tiny and the clicks, as the CLI and the Apply button do', async () => {
    const layer = createPixelLayerStep(await picture())
    const document = await documentWith([layer])
    const queued = await service.queue(ANN, {
      documentId: document.id,
      stepId: layer.id,
      prompt: {
        points: [{ x: 5, y: 5, include: true }],
        box: { left: 0, top: 0, width: 10, height: 10 },
      },
    })
    expect(queued.kind).toBe(JobKind.AiMask)
    const job = await jobOf(queued.id)
    expect(job.pool).toBe('gpu')
    expect(job.payload).toMatchObject({
      kind: JobKind.AiMask,
      documentId: document.id,
      stepId: layer.id,
      fromId: layer.id,
      tool: AiToolId.ClickSelect,
      settings: {
        model: 'sam2.1-hiera-tiny',
        prompt: {
          points: [{ x: 5, y: 5, include: true }],
          box: { left: 0, top: 0, width: 10, height: 10 },
        },
      },
      join: { mode: 'add', strength: 100 },
    })
  })

  it("adds what the clicks select to the layer's mask as an image part, and keeps the layer's pixels (decision 14)", async () => {
    const layer = createPixelLayerStep(await picture())
    const document = await documentWith([layer])
    const queued = await service.queue(ANN, {
      documentId: document.id,
      stepId: layer.id,
      prompt: CLICK,
    })
    const [report] = await handler.run(items([await jobOf(queued.id)]))
    expect(report?.outcome.state).toBe(JobState.Done)
    const after = await documents.get(ANN, document.id)
    const changed = after.pipeline.steps[0]
    if (changed?.kind !== 'pixel-layer') throw new Error('Not a pixel layer.')
    expect(changed.sourceId).toBe(layer.sourceId)
    expect(changed.mask?.steps).toHaveLength(1)
    const part = changed.mask?.steps[0] as MaskStep
    if (part.op !== 'image') throw new Error('Not an image part.')
    expect([...(await greysOfSource(part.image.sourceId))]).toEqual(
      leftHalf(WIDTH, HEIGHT),
    )
    expect(uploads).toEqual([CLICK_SELECT_IMAGE])
    expect(after.revision).toBe(document.revision + 1)
  })

  it('joins a mask the layer has as the mode and strength say', async () => {
    const layer = {
      ...createPixelLayerStep(await picture()),
      mask: asStepMask(REVEAL_ALL),
    }
    const document = await documentWith([layer])
    const queued = await service.queue(ANN, {
      documentId: document.id,
      stepId: layer.id,
      prompt: CLICK,
      mode: 'subtract',
      strength: 40,
    })
    await handler.run(items([await jobOf(queued.id)]))
    const after = await documents.get(ANN, document.id)
    expect(after.pipeline.steps[0]?.mask?.steps[1]).toMatchObject({
      op: 'image',
      mode: 'subtract',
      strength: 40,
    })
  })

  it("selects on another pixel layer for a mask layer's mask", async () => {
    const layer = createPixelLayerStep(await picture())
    const maskLayer = createMaskLayerStep(REVEAL_ALL)
    const document = await documentWith([layer, maskLayer])
    const queued = await service.queue(ANN, {
      documentId: document.id,
      stepId: maskLayer.id,
      fromId: layer.id,
      prompt: CLICK,
    })
    expect((await jobOf(queued.id)).payload).toMatchObject({ fromId: layer.id })
  })

  it("refuses clicks off the layer, a step that is not a pixel layer, another person's document and an unknown model", async () => {
    const layer = createPixelLayerStep(await picture())
    const sharpStep = createSharpStep('negate', {})
    const document = await documentWith([layer, sharpStep])
    const base = { documentId: document.id, stepId: layer.id }
    await expect(
      service.queue(ANN, {
        ...base,
        prompt: { points: [{ x: WIDTH + 1, y: 1, include: true }] },
      }),
    ).rejects.toThrow(ValidationError)
    await expect(
      service.queue(ANN, {
        ...base,
        prompt: { box: { left: 30, top: 0, width: 20, height: 5 } },
      }),
    ).rejects.toThrow(/outside the layer/)
    await expect(
      service.queue(ANN, { ...base, stepId: sharpStep.id, prompt: CLICK }),
    ).rejects.toThrow(ValidationError)
    await expect(
      service.queue(BEA, { ...base, prompt: CLICK }),
    ).rejects.toThrow()
    await expect(
      service.queue(ANN, { ...base, model: 'nope', prompt: CLICK }),
    ).rejects.toThrow(/no model "nope"/)
    await expect(
      service.queue(ANN, { ...base, prompt: { points: [] } }),
    ).rejects.toThrow(ValidationError)
    expect(engine.batches).toEqual([])
  })
})

describe('Click to select previews (decision 13)', () => {
  it('works out what the clicks select without changing the document, kept as a render the page fetches', async () => {
    const layer = createPixelLayerStep(await picture())
    const document = await documentWith([layer])
    const queued = await service.queuePreview(ANN, {
      documentId: document.id,
      stepId: layer.id,
      prompt: CLICK,
    })
    expect(queued.kind).toBe(JobKind.AiMaskPreview)
    const job = await jobOf(queued.id)
    expect(job.pool).toBe('gpu')
    const [report] = await previews.run(items([job]))
    if (report?.outcome.state !== JobState.Done)
      throw new Error('The preview did not finish.')
    const result = report.outcome.result
    if (result.kind !== JobKind.AiMaskPreview) throw new Error('Not a preview.')
    expect(result).toMatchObject({
      width: WIDTH,
      height: HEIGHT,
      left: 0,
      top: 0,
    })
    const file = await renders.find(RenderKind.MaskPreview, result.key)
    if (file === undefined) throw new Error('The preview was not kept.')
    const { data, info } = await sharp(file)
      .extractChannel(0)
      .raw()
      .toBuffer({ resolveWithObject: true })
    expect(info).toMatchObject({ width: WIDTH, height: HEIGHT })
    expect([...data]).toEqual(leftHalf(WIDTH, HEIGHT))
    expect((await documents.get(ANN, document.id)).revision).toBe(
      document.revision,
    )
    expect(uploads).toEqual([])
  })

  it('gives the same render for the same clicks on the same pixels without asking the model again', async () => {
    const layer = createPixelLayerStep(await picture())
    const document = await documentWith([layer])
    const keys: string[] = []
    for (let run = 0; run < 2; run += 1) {
      const queued = await service.queuePreview(ANN, {
        documentId: document.id,
        stepId: layer.id,
        prompt: CLICK,
      })
      const [report] = await previews.run(items([await jobOf(queued.id)]))
      if (
        report?.outcome.state === JobState.Done &&
        report.outcome.result.kind === JobKind.AiMaskPreview
      )
        keys.push(report.outcome.result.key)
    }
    expect(keys).toHaveLength(2)
    expect(keys[0]).toBe(keys[1])
    expect(engine.batches).toHaveLength(1)
  })

  it('refuses clicks off the layer as Apply does', async () => {
    const layer = createPixelLayerStep(await picture())
    const document = await documentWith([layer])
    await expect(
      service.queuePreview(ANN, {
        documentId: document.id,
        stepId: layer.id,
        prompt: { points: [{ x: 1, y: HEIGHT + 3, include: true }] },
      }),
    ).rejects.toThrow(ValidationError)
  })
})

describe('Click to select in the browser (AI tools decision 7)', () => {
  it("gives the layer's own pixels as a PNG, and adds the mask the browser worked out as Apply on the server does", async () => {
    const layer = createPixelLayerStep(await picture())
    const document = await documentWith([layer])
    const {
      picture: png,
      left,
      top,
    } = await service.layerPicture(ANN, document.id, layer.id)
    expect(await sharp(png).metadata()).toMatchObject({
      width: WIDTH,
      height: HEIGHT,
    })
    expect({ left, top }).toEqual({ left: 0, top: 0 })
    const greys = Uint8Array.from(leftHalf(WIDTH, HEIGHT))
    const matte = await sharp(greys, {
      raw: { width: WIDTH, height: HEIGHT, channels: 1 },
    })
      .png()
      .toBuffer()
    const after = await service.addMatte(
      ANN,
      { documentId: document.id, stepId: layer.id, prompt: CLICK },
      matte,
    )
    expect(after.pipeline.steps[0]?.mask?.steps).toHaveLength(1)
    expect(uploads).toEqual([CLICK_SELECT_IMAGE])
  })

  it('refuses a mask of the wrong size', async () => {
    const layer = createPixelLayerStep(await picture())
    const document = await documentWith([layer])
    const matte = await sharp(new Uint8Array(4), {
      raw: { width: 2, height: 2, channels: 1 },
    })
      .png()
      .toBuffer()
    await expect(
      service.addMatte(
        ANN,
        { documentId: document.id, stepId: layer.id, prompt: CLICK },
        matte,
      ),
    ).rejects.toThrow(ValidationError)
  })
})
