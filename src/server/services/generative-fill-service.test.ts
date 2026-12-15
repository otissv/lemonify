// @vitest-environment node
import { createHash, randomUUID } from 'node:crypto'
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import path from 'node:path'

import sharp from 'sharp'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'

import { AiToolId, GenerativeFillSettingsSchema } from '@/features/ai/ai-tools'
import {
  GENERATIVE_FILL_IMAGE,
  GENERATIVE_FILL_LAYER_NAME,
  MAX_SEED,
  NOTHING_TO_FILL,
} from '@/features/ai/generative-fill'
import type { DocumentView } from '@/features/documents/document'
import {
  createPixelLayerStep,
  isPixelLayer,
} from '@/features/pipeline/layer-kinds'
import type { PixelLayerStep } from '@/features/pipeline/layer-kinds'
import { createSharpStep, findStep } from '@/features/pipeline/pipeline'
import type { PipelineStep } from '@/features/pipeline/pipeline'
import { areaBounds, inpaintCrop } from '@/lib/ai/inpaint'
import { defaultGenerativeFillModel } from '@/lib/ai/generative-fill-catalogue'
import type { AiEngine } from '../ai/ai-engine'
import { AiToolRegistry, generativeFillEntry } from '../ai/ai-tool-registry'
import { storedAreaGreys } from '../ai/stored-area'
import { MemoryDocumentDao } from '../dao/memory/document-dao'
import { MemoryJobDao } from '../dao/memory/job-dao'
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
import { FileSourceStore } from '../tools/source-store'
import { DocumentService } from './document-service'
import { GenerativeFillService } from './generative-fill-service'
import { JobService } from './job-service'
import { LayerFills } from './layer-fills'
import { MaskPartPlacer } from './mask-part-placer.ts'
import { UsedItems } from './used-items'

const ANN = { userId: 'ann', name: 'Ann' }
const BEA = { userId: 'bea', name: 'Bea' }
const MODEL = defaultGenerativeFillModel()
const GREEN = { r: 0, g: 200, b: 0, alpha: 1 }

let root: string
let sources: MemorySourceDao
let documents: DocumentService
let service: GenerativeFillService
let uploads: string[]
let jobDao: MemoryJobDao
let handler: AiLayerHandler
let prompts: string[]

/** Fills the whole crop green, as the real engine fills it with what the prompt describes. */
const greenEngine: AiEngine = {
  run(batch) {
    const result = (async () => {
      const settings = GenerativeFillSettingsSchema.parse(batch.settings)
      prompts.push(settings.prompt)
      const done = []
      for (const request of batch.requests) {
        const { width, height } = await sharp(request.input).metadata()
        const greys = await storedAreaGreys(
          settings.area,
          width ?? 0,
          height ?? 0,
        )
        const bounds = areaBounds(greys, width ?? 0, height ?? 0)
        if (bounds === undefined) throw new Error('No area.')
        const crop = inpaintCrop(
          bounds,
          { width: width ?? 0, height: height ?? 0 },
          MODEL.crop,
        )
        await sharp({
          create: {
            width: crop.width,
            height: crop.height,
            channels: 4,
            background: GREEN,
          },
        })
          .png()
          .toFile(request.output)
        done.push({ id: request.id, width: crop.width, height: crop.height })
      }
      return done
    })()
    return { result, cancel() {} }
  },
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
    createdAt: '2026-12-14T00:00:00.000Z',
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
    'Generative fill',
  )
  for (const [index, step] of steps.entries())
    view = await documents.change(ANN, view.id, view.revision, {
      type: 'add-step',
      step,
      index,
    })
  return view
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
  root = await mkdtemp(path.join(tmpdir(), 'generative-fill-'))
  const store = new MemoryStore()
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
    depthByteLimit: Number.MAX_SAFE_INTEGER,
  })
  uploads = []
  prompts = []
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
    sourceStore: new FileSourceStore(root),
    library,
  })
  const fills = new LayerFills({ placer, documents, library })
  jobDao = new MemoryJobDao()
  const registry = new AiToolRegistry([generativeFillEntry(greenEngine)])
  handler = new AiLayerHandler({
    fills,
    registry,
    workRoot: root,
    logger: new MemoryLogger(),
  })
  service = new GenerativeFillService({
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

describe('Generative fill (AI tools decisions 99 to 105)', () => {
  it("queues a GPU Job with Kandinsky 2.2, the area as greys of the layer's own pixels, the prompt and the seed", async () => {
    const layer = createPixelLayerStep(await redPicture(40, 20))
    const document = await documentWith({ width: 40, height: 20 }, [layer])
    const queued = await service.queue(ANN, {
      documentId: document.id,
      layerId: layer.id,
      area: AREA,
      prompt: '  a wooden bench ',
      seed: 1234,
    })
    expect(queued.seed).toBe(1234)
    expect(queued.job.kind).toBe(JobKind.AiLayer)
    const job = await jobOf(queued.job.id)
    expect(job.pool).toBe('gpu')
    expect(job.payload).toMatchObject({
      kind: JobKind.AiLayer,
      documentId: document.id,
      layerId: layer.id,
      tool: AiToolId.GenerativeFill,
      settings: {
        model: MODEL.name,
        area: { left: 15, top: 12, width: 6, height: 4 },
        prompt: 'a wooden bench',
        seed: 1234,
      },
    })
  })

  it('picks a new seed when none is given, so each "Try again" fills differently (decision 104)', async () => {
    const layer = createPixelLayerStep(await redPicture(40, 20))
    const document = await documentWith({ width: 40, height: 20 }, [layer])
    const request = {
      documentId: document.id,
      layerId: layer.id,
      area: AREA,
      prompt: 'a bench',
    }
    const seeds = new Set<number>()
    for (let attempt = 0; attempt < 5; attempt += 1) {
      const { seed } = await service.queue(ANN, request)
      expect(Number.isInteger(seed)).toBe(true)
      expect(seed).toBeGreaterThanOrEqual(0)
      expect(seed).toBeLessThanOrEqual(MAX_SEED)
      seeds.add(seed)
    }
    expect(seeds.size).toBeGreaterThan(1)
  })

  it('adds the fill as a new pixel layer named Generative fill just above, placed as the layer is', async () => {
    const layer = {
      ...createPixelLayerStep(await redPicture(40, 20)),
      opacity: 70,
    }
    const document = await documentWith({ width: 40, height: 20 }, [
      layer,
      createSharpStep('blur', { sigma: 1 }),
    ])
    const queued = await service.queue(ANN, {
      documentId: document.id,
      layerId: layer.id,
      area: AREA,
      prompt: 'a bench',
      seed: 5,
    })
    const [report] = await handler.run(items([await jobOf(queued.job.id)]))
    expect(report?.outcome.state).toBe(JobState.Done)
    const added = await addedLayer(document.id, layer.id)
    expect(added).toMatchObject({
      name: GENERATIVE_FILL_LAYER_NAME,
      opacity: 70,
      anchor: layer.anchor,
    })
    expect(uploads).toEqual([GENERATIVE_FILL_IMAGE])
    expect(prompts).toEqual(['a bench'])
    const source = await sources.findById(added.sourceId ?? '')
    const { data } = await sharp(
      await readFile(path.join(root, source?.contentHash ?? '')),
    )
      .ensureAlpha()
      .raw()
      .toBuffer({ resolveWithObject: true })
    const at = (x: number, y: number) => [
      ...data.subarray((y * 40 + x) * 4, (y * 40 + x) * 4 + 4),
    ]
    expect(at(16, 13)).toEqual([0, 200, 0, 255])
  })

  it('takes an area image of the layer pixels from the command line, joined with the rectangles', async () => {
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
      {
        documentId: document.id,
        layerId: layer.id,
        area: AREA,
        prompt: 'a bench',
        seed: 1,
      },
      mask,
    )
    expect((await jobOf(queued.job.id)).payload).toMatchObject({
      settings: { area: { left: 2, top: 2, width: 19, height: 14 } },
    })
  })

  it('refuses an empty prompt, an area that covers none of the layer, a layer that is not a pixel layer, an unknown model and a seed out of range', async () => {
    const layer = createPixelLayerStep(await redPicture(40, 20))
    const blur = createSharpStep('blur', { sigma: 1 })
    const document = await documentWith({ width: 40, height: 20 }, [
      layer,
      blur,
    ])
    const base = {
      documentId: document.id,
      layerId: layer.id,
      area: AREA,
      prompt: 'a bench',
    }
    await expect(
      service.queue(ANN, { ...base, prompt: '   ' }),
    ).rejects.toThrow(ValidationError)
    await expect(
      service.queue(ANN, { ...base, area: { strokes: [], rectangles: [] } }),
    ).rejects.toThrow(NOTHING_TO_FILL)
    await expect(
      service.queue(ANN, { ...base, layerId: blur.id }),
    ).rejects.toThrow(ValidationError)
    await expect(
      service.queue(ANN, { ...base, model: 'nope' }),
    ).rejects.toThrow('There is no model "nope" for Generative fill.')
    await expect(
      service.queue(ANN, { ...base, seed: MAX_SEED + 1 }),
    ).rejects.toThrow(ValidationError)
    await expect(service.queue(ANN, { ...base, seed: 1.5 })).rejects.toThrow(
      ValidationError,
    )
  })

  it("refuses someone else's document", async () => {
    const layer = createPixelLayerStep(await redPicture(40, 20))
    const document = await documentWith({ width: 40, height: 20 }, [layer])
    await expect(
      service.queue(BEA, {
        documentId: document.id,
        layerId: layer.id,
        area: AREA,
        prompt: 'a bench',
      }),
    ).rejects.toThrow()
  })
})
