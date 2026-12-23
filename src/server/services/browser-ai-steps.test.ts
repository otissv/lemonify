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
import { createAiStep, createSharpStep } from '@/features/pipeline/pipeline'
import { SUBJECT_POSITION } from '@/features/smart-crop/subject-resize'
import type { PipelineStep } from '@/features/pipeline/pipeline'

import { MemoryDocumentDao } from '../dao/memory/document-dao'
import { MemoryResultDao } from '../dao/memory/result-dao'
import { MemoryLutDao } from '../dao/memory/lut-dao'
import { MemorySourceDao } from '../dao/memory/source-dao'
import { MemoryStore } from '../dao/memory/store'
import { MemoryWorkflowDao } from '../dao/memory/workflow-dao'
import type { Actor } from '../domain/actor'
import { ConflictError, NotFoundError, ValidationError } from '../errors'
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
import { BrowserAiSteps } from './browser-ai-steps'
import { DocumentService } from './document-service'
import { ResultService } from './result-service'
import { base64Of } from '../handlers/base64.ts'
import { UsedItems } from './used-items'

const ANN = { userId: 'ann', name: 'Ann' }
const BEA = { userId: 'bea', name: 'Bea' }
const WIDTH = 40
const HEIGHT = 20
const DENOISE = {
  tool: AiToolId.Denoise,
  settings: { model: 'scunet-real-psnr' },
} as const
const UPSCALE = {
  tool: AiToolId.Upscale,
  settings: { model: 'm', scale: 2, iterations: 1, tta: false },
} as const

let root: string
let sources: MemorySourceDao
let documentDao: MemoryDocumentDao
let documents: DocumentService
let planner: DocumentPlanner
let changes: RecordingPublisher
let service: BrowserAiSteps

async function halves(owner: Actor = ANN): Promise<string> {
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
  const { source } = await sources.insert({
    id: randomUUID(),
    ownerId: owner.userId,
    contentHash,
    fileName: 'halves.png',
    mediaType: 'image/png',
    bytes: png.length,
    width: WIDTH,
    height: HEIGHT,
    createdAt: '2026-12-12T00:00:00.000Z',
  })
  return source.id
}

async function documentWith(
  steps: ReadonlyArray<PipelineStep>,
  owner: Actor = ANN,
): Promise<DocumentView> {
  let view = await documents.createBlank(
    owner,
    { width: WIDTH, height: HEIGHT, background: 'transparent' },
    'Denoise',
  )
  for (const [index, step] of steps.entries())
    view = await documents.change(owner, view.id, view.revision, {
      type: 'add-step',
      step,
      index,
    })
  return view
}

function greyPng(width: number, height: number): Promise<Buffer> {
  return sharp({
    create: { width, height, channels: 4, background: '#808080' },
  })
    .png()
    .toBuffer()
}

async function pendingIds(documentId: string): Promise<string[]> {
  const record = await documentDao.findById(documentId)
  if (record === null) throw new Error('No such document.')
  const ids: string[] = []
  for (const { step } of (await planner.plan(record)).pending) ids.push(step.id)
  return ids
}

beforeEach(async () => {
  root = await mkdtemp(path.join(tmpdir(), 'browser-ai-steps-'))
  const store = new MemoryStore()
  sources = new MemorySourceDao(store)
  documentDao = new MemoryDocumentDao(store)
  const workflows = new MemoryWorkflowDao(store)
  const usedItems = new UsedItems({ documents: documentDao, workflows })
  changes = new RecordingPublisher()
  documents = new DocumentService({
    luts: new MemoryLutDao(store),
    documents: documentDao,
    sources,
    clock: new FixedClock(),
    ids: new SequenceIds('doc'),
    cleanup: { onDocumentDeleted: async () => {} },
    changes: new RecordingPublisher(),
    usedItems,
    strokeByteLimit: Number.MAX_SAFE_INTEGER,
    depthByteLimit: Number.MAX_SAFE_INTEGER,
  })
  const results = new ResultService({
    results: new MemoryResultDao(),
    store: new MemoryResultStore(),
    clock: new FixedClock(),
    ids: new SequenceIds('res'),
    maxBytesPerUser: Number.MAX_SAFE_INTEGER,
    changes,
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
  service = new BrowserAiSteps({
    documentDao,
    planner,
    engine: new SharpImageEngine(),
    results,
    usedItems,
    changes,
    workRoot: root,
  })
})

afterEach(async () => {
  await rm(root, { recursive: true, force: true })
})

describe('an AI step worked out in the browser (AI tools decision 38)', () => {
  it('gives the browser the picture before the step and the key its result is kept under', async () => {
    const denoise = createAiStep(DENOISE)
    const document = await documentWith([
      createPixelLayerStep(await halves()),
      denoise,
    ])
    const picture = await service.picture(ANN, document.id, denoise.id)
    const { data, info } = await sharp(picture.png)
      .raw()
      .toBuffer({ resolveWithObject: true })
    expect([info.width, info.height]).toEqual([WIDTH, HEIGHT])
    expect(data[0]).toBeGreaterThan(200)
    expect(picture.key).toMatch(/^[0-9a-f]{64}$/)
  })

  it('says which tool and settings the step first in line runs, without drawing its picture', async () => {
    const denoise = createAiStep(DENOISE)
    const document = await documentWith([
      createPixelLayerStep(await halves()),
      denoise,
    ])
    expect(await service.step(ANN, document.id, denoise.id)).toEqual(DENOISE)
    await expect(service.step(BEA, document.id, denoise.id)).rejects.toThrow(
      NotFoundError,
    )
  })

  it("keeps the result the browser sends as the step's Result, so the step has run", async () => {
    const denoise = createAiStep(DENOISE)
    const document = await documentWith([
      createPixelLayerStep(await halves()),
      denoise,
    ])
    const { key } = await service.picture(ANN, document.id, denoise.id)
    const saved = await service.save(ANN, {
      documentId: document.id,
      stepId: denoise.id,
      key,
      result: base64Of(await greyPng(WIDTH, HEIGHT)),
    })
    expect(saved.resultId).toMatch(/^res/)
    expect(await pendingIds(document.id)).toEqual([])
    expect(changes.eventsFor(ANN.userId).length).toBeGreaterThan(0)
  })

  it('refuses a result of another size than the step gives', async () => {
    const denoise = createAiStep(DENOISE)
    const document = await documentWith([
      createPixelLayerStep(await halves()),
      denoise,
    ])
    const { key } = await service.picture(ANN, document.id, denoise.id)
    await expect(
      service.save(ANN, {
        documentId: document.id,
        stepId: denoise.id,
        key,
        result: base64Of(await greyPng(WIDTH / 2, HEIGHT)),
      }),
    ).rejects.toThrow(
      new ValidationError(
        'The result is 20 × 20, not the 40 × 20 the step gives.',
      ),
    )
    await expect(
      service.save(ANN, {
        documentId: document.id,
        stepId: denoise.id,
        key,
        result: base64Of(new TextEncoder().encode('not a picture')),
      }),
    ).rejects.toThrow(new ValidationError('The result is not a PNG picture.'))
  })

  it('refuses a result worked out from a picture that has changed since', async () => {
    const denoise = createAiStep(DENOISE)
    let document = await documentWith([
      createPixelLayerStep(await halves()),
      denoise,
    ])
    const { key } = await service.picture(ANN, document.id, denoise.id)
    document = await documents.change(ANN, document.id, document.revision, {
      type: 'add-step',
      step: createSharpStep('flip'),
      index: 1,
    })
    await expect(
      service.save(ANN, {
        documentId: document.id,
        stepId: denoise.id,
        key,
        result: base64Of(await greyPng(WIDTH, HEIGHT)),
      }),
    ).rejects.toThrow(ConflictError)
  })

  it('refuses a step that only runs on the server, a later AI step before an earlier one, and one that has run', async () => {
    const upscale = createAiStep(UPSCALE)
    const first = createAiStep(DENOISE)
    const second = createAiStep(DENOISE)
    const layer = createPixelLayerStep(await halves())
    const serverOnly = await documentWith([layer, upscale])
    await expect(
      service.picture(ANN, serverOnly.id, upscale.id),
    ).rejects.toThrow(new ValidationError('Upscale runs only on the server.'))
    const two = await documentWith([
      createPixelLayerStep(await halves()),
      first,
      second,
    ])
    await expect(service.picture(ANN, two.id, second.id)).rejects.toThrow(
      new ValidationError('Run the earlier AI steps first.'),
    )
    const { key } = await service.picture(ANN, two.id, first.id)
    await service.save(ANN, {
      documentId: two.id,
      stepId: first.id,
      key,
      result: base64Of(await greyPng(WIDTH, HEIGHT)),
    })
    await expect(service.picture(ANN, two.id, first.id)).rejects.toThrow(
      ConflictError,
    )
  })

  it("refuses another person's document", async () => {
    const denoise = createAiStep(DENOISE)
    const document = await documentWith(
      [createPixelLayerStep(await halves(BEA)), denoise],
      BEA,
    )
    await expect(service.picture(ANN, document.id, denoise.id)).rejects.toThrow(
      NotFoundError,
    )
  })
})

/** A matte the size of the picture, white over its left half, where `halves` is red. */
function leftHalfMatte(): Promise<Buffer> {
  return sharp({
    create: {
      width: WIDTH,
      height: HEIGHT,
      channels: 4,
      background: '#000000',
    },
  })
    .composite([
      {
        input: {
          create: {
            width: WIDTH / 2,
            height: HEIGHT,
            channels: 4,
            background: '#ffffff',
          },
        },
        left: 0,
        top: 0,
      },
    ])
    .png()
    .toBuffer()
}

describe('a Subject (AI) resize worked out in the browser (AI tools decisions 58 and 59)', () => {
  function subjectResize() {
    return createSharpStep('resize', {
      width: HEIGHT,
      height: HEIGHT,
      position: SUBJECT_POSITION,
    })
  }

  it("says it runs Smart crop's U²-Net, and gives the picture before the resize", async () => {
    const resize = subjectResize()
    const document = await documentWith([
      createPixelLayerStep(await halves()),
      resize,
    ])
    expect(await service.step(ANN, document.id, resize.id)).toEqual({
      tool: AiToolId.Saliency,
      settings: { model: 'u2net' },
    })
    const picture = await service.picture(ANN, document.id, resize.id)
    const info = await sharp(picture.png).metadata()
    expect([info.width, info.height]).toEqual([WIDTH, HEIGHT])
  })

  it('keeps the matte the browser sends, and the resize then crops by it', async () => {
    const resize = subjectResize()
    const document = await documentWith([
      createPixelLayerStep(await halves()),
      resize,
    ])
    const { key } = await service.picture(ANN, document.id, resize.id)
    await service.save(ANN, {
      documentId: document.id,
      stepId: resize.id,
      key,
      result: base64Of(await leftHalfMatte()),
    })
    expect(await pendingIds(document.id)).toEqual([])

    const record = await documentDao.findById(document.id)
    if (record === null) throw new Error('No such document.')
    const plan = await planner.plan(record)
    expect(plan.steps.at(-1)).toMatchObject({
      kind: 'subject-resize',
      options: { width: HEIGHT, height: HEIGHT },
    })
  })

  it('refuses a matte of another size than the picture before the resize', async () => {
    const resize = subjectResize()
    const document = await documentWith([
      createPixelLayerStep(await halves()),
      resize,
    ])
    const { key } = await service.picture(ANN, document.id, resize.id)
    await expect(
      service.save(ANN, {
        documentId: document.id,
        stepId: resize.id,
        key,
        result: base64Of(await greyPng(HEIGHT, HEIGHT)),
      }),
    ).rejects.toThrow(
      new ValidationError(
        'The result is 20 × 20, not the 40 × 20 the step gives.',
      ),
    )
  })
})
