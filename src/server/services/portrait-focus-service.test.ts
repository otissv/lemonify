import { MemorySourceStore } from '../testing/fakes'
// @vitest-environment node
import { createHash, randomUUID } from 'node:crypto'
import { mkdtemp, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import path from 'node:path'

import sharp from 'sharp'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'

import { AiToolId } from '@/features/ai/ai-tools'
import type { DocumentView } from '@/features/documents/document'
import { createPixelLayerStep } from '@/features/pipeline/layer-kinds'
import {
  createAiStep,
  createGroupStep,
  createSharpStep,
} from '@/features/pipeline/pipeline'
import type { PipelineStep } from '@/features/pipeline/pipeline'
import {
  DEFAULT_PORTRAIT_FOCUS_SETTINGS,
  createPortraitFocusStep,
} from '@/features/portrait-focus/portrait-focus'

import { AiToolRegistry, depthMapEntry } from '../ai/ai-tool-registry'
import type { AiBatch, AiEngine, RunningAi } from '../ai/ai-engine'
import { MemoryDocumentDao } from '../dao/memory/document-dao'
import { MemoryJobDao } from '../dao/memory/job-dao'
import { MemoryResultDao } from '../dao/memory/result-dao'
import { MemoryLutDao } from '../dao/memory/lut-dao'
import { MemorySourceDao } from '../dao/memory/source-dao'
import { MemoryStore } from '../dao/memory/store'
import { MemoryWorkflowDao } from '../dao/memory/workflow-dao'
import type { Actor } from '../domain/actor'
import { NotFoundError, ValidationError } from '../errors'
import { MemoryLogger } from '../http/logger'
import { PortraitDepthHandler } from '../jobs/handlers/portrait-depth-handler'
import { JobKind, JobState } from '../jobs/job-types'
import { DocumentPlanner } from '../render/document-planner'
import {
  FixedClock,
  MemoryResultStore,
  RecordingPreviewCopies,
  RecordingPublisher,
  SequenceIds,
} from '../testing/fakes'
import { SharpImageEngine } from '../tools/image-engine'
import { FileRenderStore } from '../tools/render-store'
import { testSourceStore } from '../testing/test-source-store'
import { DocumentService } from './document-service'
import { JobService } from './job-service'
import { PortraitDepths } from './portrait-depths'
import { PortraitFocusService } from './portrait-focus-service'
import { ResultService } from './result-service'
import { base64Of } from '../handlers/base64.ts'
import { UsedItems } from './used-items'

const ANN = { userId: 'ann', name: 'Ann' }
const BEA = { userId: 'bea', name: 'Bea' }
const WIDTH = 40
const HEIGHT = 20

let root: string
let sources: MemorySourceDao
let documents: DocumentService
let planner: DocumentPlanner
let jobDao: MemoryJobDao
let engine: NearLeftEngine
let handler: PortraitDepthHandler
let service: PortraitFocusService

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

/** A depth model that calls whatever is red near and the rest far, and notes the pictures it was given. */
class NearLeftEngine implements AiEngine {
  readonly batches: AiBatch[] = []
  readonly reds: boolean[] = []
  run(batch: AiBatch): RunningAi {
    this.batches.push(batch)
    const work = async () => {
      const done = []
      for (const request of batch.requests) {
        const { data, info } = await sharp(request.input)
          .ensureAlpha()
          .raw()
          .toBuffer({ resolveWithObject: true })
        const greys = new Uint8Array(info.width * info.height)
        for (let index = 0; index < greys.length; index += 1)
          greys[index] = (data[index * 4] ?? 0) > 128 ? 255 : 0
        this.reds.push((data[0] ?? 0) > 128)
        await sharp(greys, {
          raw: { width: info.width, height: info.height, channels: 1 },
        })
          .toColourspace('b-w')
          .png()
          .toFile(request.output)
        done.push({ id: request.id, width: info.width, height: info.height })
      }
      return done
    }
    return { result: work(), cancel: () => {} }
  }
}

async function documentWith(
  steps: ReadonlyArray<PipelineStep>,
  owner: Actor = ANN,
): Promise<DocumentView> {
  let view = await documents.createBlank(
    owner,
    { width: WIDTH, height: HEIGHT, background: 'transparent' },
    'Portrait',
  )
  for (const [index, step] of steps.entries())
    view = await documents.change(owner, view.id, view.revision, {
      type: 'add-step',
      step,
      index,
    })
  return view
}

function items(
  jobs: ReadonlyArray<
    NonNullable<Awaited<ReturnType<MemoryJobDao['findById']>>>
  >,
) {
  return jobs.map((job) => ({
    job,
    context: {
      signal: new AbortController().signal,
      setProgress() {},
      ranOnCpu() {},
    },
  }))
}

/** Works the depth out on the server, as the GPU worker would. */
async function workOutDepth(documentId: string, stepId: string) {
  const queued = await service.queueDepth(ANN, { documentId, stepId })
  const job = await jobDao.findById(queued.id)
  if (job === null) throw new Error('The job was not queued.')
  const [report] = await handler.run(items([job]))
  return { queued, job, report }
}

function focusStep(view: DocumentView, at = -1) {
  const step = view.pipeline.steps.at(at)
  if (step?.kind !== 'portrait-focus') throw new Error('Not Portrait focus.')
  return step
}

async function greysOf(documentId: string, digest: string): Promise<number[]> {
  const png = await documentDao.findDepth(documentId, digest)
  if (png === null) throw new Error('No such depth.')
  return [...(await sharp(png).extractChannel(0).raw().toBuffer())]
}

async function depthSteps(documentId: string) {
  const record = await documentDao.findById(documentId)
  if (record === null) throw new Error('No such document.')
  return (await planner.plan(record)).depthSteps
}

let documentDao: MemoryDocumentDao

beforeEach(async () => {
  root = await mkdtemp(path.join(tmpdir(), 'portrait-focus-'))
  const store = new MemoryStore()
  sources = new MemorySourceDao(store)
  documentDao = new MemoryDocumentDao(store)
  const workflows = new MemoryWorkflowDao(store)
  documents = new DocumentService({
    luts: new MemoryLutDao(store),
    documents: documentDao,
    sources,
    clock: new FixedClock(),
    ids: new SequenceIds('doc'),
    cleanup: { onDocumentDeleted: async () => {} },
    changes: new RecordingPublisher(),
    usedItems: new UsedItems({ documents: documentDao, workflows }),
    strokeByteLimit: Number.MAX_SAFE_INTEGER,
    depthByteLimit: Number.MAX_SAFE_INTEGER,
  })
  const results = new ResultService({
    results: new MemoryResultDao(),
    store: new MemoryResultStore(),
    clock: new FixedClock(),
    ids: new SequenceIds('res'),
    maxBytesPerUser: Number.MAX_SAFE_INTEGER,
    changes: new RecordingPublisher(),
    previewCopies: new RecordingPreviewCopies(),
  })
  planner = new DocumentPlanner({
    luts: new MemoryLutDao(store),
    lutStore: new MemorySourceStore(),
    documents: documentDao,
    workflows,
    sources,
    sourceStore: testSourceStore(root),
    renders: new FileRenderStore(path.join(root, 'renders'), 1_000_000_000),
    results,
  })
  const depths = new PortraitDepths({
    documents,
    documentDao,
    planner,
    engine: new SharpImageEngine(),
    workRoot: root,
  })
  jobDao = new MemoryJobDao()
  engine = new NearLeftEngine()
  const registry = new AiToolRegistry([depthMapEntry(engine)])
  handler = new PortraitDepthHandler({
    depths,
    registry,
    workRoot: root,
    logger: new MemoryLogger(),
  })
  service = new PortraitFocusService({
    depths,
    documents,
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

describe('adding Portrait focus (AI tools decisions 25 and 27)', () => {
  it('adds the step at the end with the settings given, before its depth is worked out', async () => {
    const document = await documentWith([createPixelLayerStep(await halves())])
    const added = await service.add(ANN, {
      documentId: document.id,
      settings: { strength: 80 },
    })
    const step = focusStep(added.document)
    expect(step.id).toBe(added.stepId)
    expect(step.settings).toEqual({
      ...DEFAULT_PORTRAIT_FOCUS_SETTINGS,
      strength: 80,
    })
    expect(step.depth).toBeUndefined()
  })

  it('adds it where it is asked, in a group too', async () => {
    const flip = createSharpStep('flip')
    const group = createGroupStep([flip])
    const document = await documentWith([
      createPixelLayerStep(await halves()),
      group,
    ])
    const added = await service.add(ANN, {
      documentId: document.id,
      parentId: group.id,
      index: 0,
    })
    const inGroup = added.document.pipeline.steps[1]
    expect(inGroup?.kind === 'group' && inGroup.steps[0]?.kind).toBe(
      'portrait-focus',
    )
  })

  it("refuses someone else's document", async () => {
    const document = await documentWith([], BEA)
    await expect(service.add(ANN, { documentId: document.id })).rejects.toThrow(
      NotFoundError,
    )
  })
})

describe('working the depth out on the server (decisions 25 and 28)', () => {
  it('queues a GPU Job with the Depth map model', async () => {
    const focus = createPortraitFocusStep()
    const document = await documentWith([
      createPixelLayerStep(await halves()),
      focus,
    ])
    const queued = await service.queueDepth(ANN, {
      documentId: document.id,
      stepId: focus.id,
    })
    expect(queued.kind).toBe(JobKind.PortraitDepth)
    const job = await jobDao.findById(queued.id)
    expect(job?.pool).toBe('gpu')
    expect(job?.payload).toMatchObject({
      kind: JobKind.PortraitDepth,
      documentId: document.id,
      stepId: focus.id,
      settings: { model: 'depth-anything-v2-small' },
    })
  })

  it('reads the picture before the step and keeps the depth with the document, not in the library (decision 40)', async () => {
    const focus = createPortraitFocusStep()
    const document = await documentWith([
      createPixelLayerStep(await halves()),
      focus,
    ])

    const { report } = await workOutDepth(document.id, focus.id)

    expect(report?.outcome.state).toBe(JobState.Done)
    const after = await documents.get(ANN, document.id)
    const depth = focusStep(after).depth
    expect(depth).toBeDefined()
    const greys = await greysOf(document.id, depth?.digest ?? '')
    expect(greys[0]).toBe(255)
    expect(greys[WIDTH - 1]).toBe(0)
    expect(await sources.countByOwner(ANN.userId)).toBe(1)
    expect(await depthSteps(document.id)).toEqual([
      { stepId: focus.id, key: depth?.from, outOfDate: false },
    ])
  })

  it('gives the depth to its owner by its digest, and to no one else', async () => {
    const focus = createPortraitFocusStep()
    const document = await documentWith([
      createPixelLayerStep(await halves()),
      focus,
    ])
    await workOutDepth(document.id, focus.id)
    const digest =
      focusStep(await documents.get(ANN, document.id)).depth?.digest ?? ''

    expect(await service.depthPicture(ANN, digest)).toEqual(
      await documentDao.findDepth(document.id, digest),
    )
    await expect(service.depthPicture(BEA, digest)).rejects.toThrow(
      NotFoundError,
    )
  })

  it('works it out from the picture the steps before it make', async () => {
    const focus = createPortraitFocusStep()
    const document = await documentWith([
      createPixelLayerStep(await halves()),
      createSharpStep('flop'),
      focus,
    ])
    await workOutDepth(document.id, focus.id)
    expect(engine.reds).toEqual([false])
  })

  it('keys the depth as the planner keys the picture before a step in a group', async () => {
    const focus = createPortraitFocusStep()
    const document = await documentWith([
      createPixelLayerStep(await halves()),
      createGroupStep([createSharpStep('flop'), focus]),
    ])
    await workOutDepth(document.id, focus.id)
    expect(await depthSteps(document.id)).toEqual([
      expect.objectContaining({ stepId: focus.id, outOfDate: false }),
    ])
  })

  it('says the depth is out of date when the picture before it changes, and works it out again when asked (decision 30)', async () => {
    const focus = createPortraitFocusStep()
    const document = await documentWith([
      createPixelLayerStep(await halves()),
      focus,
    ])
    await workOutDepth(document.id, focus.id)
    const changed = await documents.get(ANN, document.id)
    await documents.change(ANN, document.id, changed.revision, {
      type: 'add-step',
      step: createSharpStep('flop'),
      index: 1,
    })
    expect(await depthSteps(document.id)).toEqual([
      expect.objectContaining({ outOfDate: true }),
    ])

    await workOutDepth(document.id, focus.id)

    expect(await depthSteps(document.id)).toEqual([
      expect.objectContaining({ outOfDate: false }),
    ])
    expect(engine.reds).toEqual([true, false])
  })

  it('waits for the AI steps before it to run first', async () => {
    const focus = createPortraitFocusStep()
    const document = await documentWith([
      createPixelLayerStep(await halves()),
      createAiStep({
        tool: AiToolId.Upscale,
        settings: { model: 'm', scale: 2, iterations: 1, tta: false },
      }),
      focus,
    ])
    const { report } = await workOutDepth(document.id, focus.id)
    expect(report?.outcome).toEqual({
      state: JobState.Failed,
      error: 'Run the AI steps before Portrait focus first.',
    })
  })

  it('refuses a step that is not Portrait focus, and one that is gone', async () => {
    const flip = createSharpStep('flip')
    const document = await documentWith([flip])
    await expect(
      service.queueDepth(ANN, { documentId: document.id, stepId: flip.id }),
    ).rejects.toThrow(ValidationError)
    await expect(
      service.queueDepth(ANN, { documentId: document.id, stepId: 'gone' }),
    ).rejects.toThrow(ValidationError)
  })

  it('refuses a model the Depth map tool does not have', async () => {
    const focus = createPortraitFocusStep()
    const document = await documentWith([focus])
    await expect(
      service.queueDepth(ANN, {
        documentId: document.id,
        stepId: focus.id,
        model: 'nope',
      }),
    ).rejects.toThrow(ValidationError)
  })
})

describe('working the depth out in the browser (decision 28)', () => {
  it('gives the picture before the step and its key, and saves the depth the browser worked out', async () => {
    const focus = createPortraitFocusStep()
    const document = await documentWith([
      createPixelLayerStep(await halves()),
      focus,
    ])

    const before = await service.pictureBefore(ANN, document.id, focus.id)
    const { width, height } = await sharp(before.png).metadata()
    expect({ width, height }).toEqual({ width: WIDTH, height: HEIGHT })

    const depth = await sharp({
      create: {
        width: WIDTH,
        height: HEIGHT,
        channels: 3,
        background: '#808080',
      },
    })
      .png()
      .toBuffer()
    const saved = await service.saveDepth(ANN, {
      documentId: document.id,
      stepId: focus.id,
      from: before.from,
      depth: base64Of(depth),
    })
    expect(focusStep(saved).depth?.from).toBe(before.from)
    expect(await depthSteps(document.id)).toEqual([
      expect.objectContaining({ outOfDate: false }),
    ])
  })

  it('refuses a depth that is not an image', async () => {
    const focus = createPortraitFocusStep()
    const document = await documentWith([focus])
    await expect(
      service.saveDepth(ANN, {
        documentId: document.id,
        stepId: focus.id,
        from: 'a'.repeat(64),
        depth: base64Of(new Uint8Array([1, 2, 3])),
      }),
    ).rejects.toThrow(ValidationError)
  })
})

describe('picking the focus on the canvas (decision 27)', () => {
  it('sets the focus to the depth where the canvas was clicked', async () => {
    const focus = createPortraitFocusStep({
      ...DEFAULT_PORTRAIT_FOCUS_SETTINGS,
      focus: 0.5,
    })
    const document = await documentWith([
      createPixelLayerStep(await halves()),
      focus,
    ])
    await workOutDepth(document.id, focus.id)

    const far = await service.focusAt(ANN, {
      documentId: document.id,
      stepId: focus.id,
      x: WIDTH - 2,
      y: 5,
    })
    expect(focusStep(far).settings.focus).toBe(0)
    const near = await service.focusAt(ANN, {
      documentId: document.id,
      stepId: focus.id,
      x: 1,
      y: 5,
    })
    expect(focusStep(near).settings.focus).toBe(1)
  })

  it('refuses a click before the depth is worked out, and one off the canvas', async () => {
    const focus = createPortraitFocusStep()
    const document = await documentWith([
      createPixelLayerStep(await halves()),
      focus,
    ])
    await expect(
      service.focusAt(ANN, {
        documentId: document.id,
        stepId: focus.id,
        x: 1,
        y: 1,
      }),
    ).rejects.toThrow(ValidationError)
    await workOutDepth(document.id, focus.id)
    await expect(
      service.focusAt(ANN, {
        documentId: document.id,
        stepId: focus.id,
        x: WIDTH,
        y: 1,
      }),
    ).rejects.toThrow(ValidationError)
  })
})
