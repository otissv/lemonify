import { tmpdir } from 'node:os'
import path from 'node:path'

import { beforeEach, describe, expect, it, vi } from 'vitest'

import { createQueryClient } from '@/features/app/query-client'
import { aiStandIn } from '@/features/ai/ai-stand-ins'
import { AiToolId } from '@/features/ai/ai-tools'
import {
  getDrawing,
  getDrawingPart,
} from '@/features/documents/documents-client'
import { drawingQuery } from '@/features/documents/drawing-queries'
import { planLookups } from '@/features/documents/plan-lookups'
import type { Stroke } from '@/features/painting/stroke'
import { canvasOfSize } from '@/features/pipeline/canvas'
import {
  createDocumentLayerStep,
  createPixelLayerStep,
  createWorkflowLayerStep,
} from '@/features/pipeline/layer-kinds'
import {
  createAiStep,
  createEmbeddedDocumentStep,
  createGroupStep,
  createPipeline,
  createSharpStep,
  planSteps,
} from '@/features/pipeline/pipeline'
import type { Pipeline, PipelineStep } from '@/features/pipeline/pipeline'
import { planKey, planPipeline } from '@/features/pipeline/plan/plan-pipeline'
import type {
  PipelinePlan,
  PlanPipelineOptions,
} from '@/features/pipeline/plan/plan-pipeline'
import { workflowDefinition } from '@/test/workflow-fixtures'

import { MemoryDocumentDao } from '../dao/memory/document-dao.ts'
import { MemoryResultDao } from '../dao/memory/result-dao.ts'
import { MemoryLutDao } from '../dao/memory/lut-dao'
import { MemorySourceDao } from '../dao/memory/source-dao.ts'
import { MemoryStore } from '../dao/memory/store.ts'
import { MemoryWorkflowDao } from '../dao/memory/workflow-dao.ts'
import type { DocumentRecord } from '../dao/document-dao.ts'
import { ResultKind } from '../dao/result-dao.ts'
import { storedStroke } from '../painting/stroke-records.ts'
import type { StrokeRecord } from '../painting/stroke-records.ts'
import { ResultService } from '../services/result-service.ts'
import {
  FixedClock,
  MemoryResultStore,
  MemorySourceStore,
  RecordingPreviewCopies,
  RecordingPublisher,
  SequenceIds,
} from '../testing/fakes.ts'
import { FileRenderStore } from '../tools/render-store.ts'
import { DocumentPlanner } from './document-planner.ts'

vi.mock('@/features/documents/documents-client', () => ({
  getDrawing: vi.fn(),
  getDrawingPart: vi.fn(),
}))

const ANN = 'ann'
const NOW = '2026-12-01T00:00:00.000Z'
const CANVAS = canvasOfSize(64, 48)
const UPSCALE = {
  tool: AiToolId.Upscale,
  settings: { model: 'm', scale: 2, iterations: 1, tta: false },
} as const
const STROKE_IDS = [
  '11111111-1111-4111-8111-111111111111',
  '22222222-2222-4222-8222-222222222222',
]

let memory: MemoryStore
let documents: MemoryDocumentDao
let resultDao: MemoryResultDao
let resultStore: MemoryResultStore
let planner: DocumentPlanner
/** The content hash of each image, by id, to tell a server file and a browser address of the same image apart from others. */
let hashes: Map<string, string>
let nextDocument = 0

function stroke(id: string): Stroke {
  return {
    id,
    tool: 'paint',
    colour: '#ff0000',
    brush: { size: 6, hardness: 100, opacity: 100, flow: 100, spacing: 10 },
    points: [
      [1, 1, 1],
      [20, 12, 1],
    ],
    clip: [
      [0, 0],
      [64, 0],
      [64, 48],
      [0, 48],
    ],
  }
}

async function addImage(id: string, ownerId = ANN): Promise<void> {
  const contentHash = String(hashes.size + 1)
    .repeat(64)
    .slice(0, 64)
  hashes.set(id, contentHash)
  await new MemorySourceDao(memory).insert({
    id,
    ownerId,
    contentHash,
    fileName: `${id}.png`,
    mediaType: 'image/png',
    bytes: 10,
    width: 30,
    height: 20,
    createdAt: NOW,
  })
}

async function addDocument(
  steps: ReadonlyArray<PipelineStep>,
  strokes: StrokeRecord[] = [],
): Promise<DocumentRecord> {
  nextDocument += 1
  const record: DocumentRecord = {
    id: `doc-${nextDocument}`,
    ownerId: ANN,
    name: `Document ${nextDocument}`,
    pipeline: createPipeline(CANVAS, steps),
    revision: 0,
    detailsRevision: 0,
    historyCursor: 0,
    createdAt: NOW,
    updatedAt: NOW,
  }
  await documents.insert(record, [], {
    strokes,
    byteLimit: Number.MAX_SAFE_INTEGER,
  })
  return record
}

async function addAiResult(key: string): Promise<void> {
  await resultDao.insert({
    id: `res-${key.slice(0, 6)}`,
    ownerId: ANN,
    kind: ResultKind.AiStep,
    key,
    documentId: null,
    stepId: null,
    workflowRunId: null,
    fileName: 'out.png',
    mediaType: 'image/png',
    bytes: 6,
    createdAt: NOW,
  })
  resultStore.files.set(key, 'pixels')
}

beforeEach(async () => {
  memory = new MemoryStore()
  documents = new MemoryDocumentDao(memory)
  resultDao = new MemoryResultDao()
  resultStore = new MemoryResultStore()
  hashes = new Map()
  const results = new ResultService({
    results: resultDao,
    store: resultStore,
    clock: new FixedClock(),
    ids: new SequenceIds('res'),
    maxBytesPerUser: Number.MAX_SAFE_INTEGER,
    changes: new RecordingPublisher(),
    previewCopies: new RecordingPreviewCopies(),
  })
  planner = new DocumentPlanner({
    luts: new MemoryLutDao(memory),
    lutStore: new MemorySourceStore(),
    documents,
    workflows: new MemoryWorkflowDao(memory),
    sources: new MemorySourceDao(memory),
    sourceStore: new MemorySourceStore(),
    renders: new FileRenderStore(
      path.join(tmpdir(), 'plan-parity-depths'),
      Number.MAX_SAFE_INTEGER,
    ),
    results,
  })
  await addImage('image-a')
  await addImage('image-b')
  await addImage('image-bea', 'bea')
})

/** A plan with every image named by its content, where the server gives a file and the browser an address. */
function comparable(plan: PipelinePlan): unknown {
  const text = JSON.stringify({
    ...plan,
    subPlans: [...plan.subPlans.entries()].map(([id, inner]) => [
      id,
      comparable(inner),
    ]),
  })
  return JSON.parse(
    text
      .replace(/memory:\/\/([0-9a-f]{64})/g, 'image:$1')
      .replace(/memory-results:\/\/([0-9a-f]{64})/g, 'result:$1')
      .replace(
        /\/api\/v1\/preview-copies\/ai-results\/([0-9a-f]{64})/g,
        'result:$1',
      )
      .replace(
        /\/api\/v1\/preview-copies\/images\/([^"]+)/g,
        (_, id: string) => `image:${hashes.get(decodeURIComponent(id))}`,
      ),
  )
}

/** Plans the document on the server, and in the browser from only what the server sent it, and says both plans are the same. */
async function expectSamePlans(
  document: DocumentRecord,
  options: PlanPipelineOptions,
): Promise<void> {
  const server = await planner.plan(document, options)
  const client = createQueryClient()
  vi.mocked(getDrawing).mockResolvedValue(await planner.inputs(document))
  vi.mocked(getDrawingPart).mockImplementation(async (query) => {
    throw Object.assign(
      new Error(`The browser had to ask for ${JSON.stringify(query)}.`),
      { status: 400 },
    )
  })
  await client.fetchQuery(drawingQuery(client, document.id))
  const browser = await planPipeline(
    document.pipeline.canvas,
    planSteps(document.pipeline),
    planLookups(client, document.id),
    options,
  )
  expect(comparable(browser)).toEqual(comparable(server))
  expect(await planKey(browser)).toBe(await planKey(server))
}

async function expectSame(
  steps: ReadonlyArray<PipelineStep>,
  strokes: StrokeRecord[] = [],
): Promise<void> {
  const document = await addDocument(steps, strokes)
  await expectSamePlans(document, {})
  await expectSamePlans(document, { standIn: aiStandIn })
}

describe('the browser plans a pipeline as the server does, from what the server sent it (section 3 of the browser preview to-do)', () => {
  it('for Sharp steps, blended steps, steps that are off and steps not set up', async () => {
    await expectSame([
      createSharpStep('blur', { sigma: 2 }),
      {
        ...createSharpStep('flip'),
        blend: { mode: 'multiply', opacity: 50 },
      },
      { ...createSharpStep('flop'), enabled: false },
      createSharpStep('extract'),
    ])
  })

  it('for a step that uses a second image, there or gone', async () => {
    await expectSame([
      createSharpStep('boolean', { operand: 'image-b', operator: 'and' }),
      createSharpStep('boolean', { operand: 'image-bea', operator: 'or' }),
    ])
  })

  it('for pixel layers, with an image, with another User’s image, and with none', async () => {
    await expectSame([
      createPixelLayerStep('image-a'),
      createPixelLayerStep('image-bea'),
      createPixelLayerStep(),
      createSharpStep('flip'),
    ])
  })

  it('for a painted layer', async () => {
    const first = storedStroke(stroke(STROKE_IDS[0] ?? ''), null)
    const second = storedStroke(stroke(STROKE_IDS[1] ?? ''), first)
    const painted = {
      ...createPixelLayerStep('image-a'),
      painting: { head: second.id, count: 2 },
    }
    await expectSame([painted], [first, second])
  })

  it('for AI steps that have not run, and one that has, with the steps after them', async () => {
    const ai = createAiStep(UPSCALE)
    const flip = createSharpStep('flip')
    const steps = [createPixelLayerStep('image-a'), ai, flip]
    await expectSame(steps)

    const document = await addDocument(steps)
    const [planned] = (await planner.plan(document)).aiSteps
    if (planned === undefined) throw new Error('No AI step was planned.')
    await addAiResult(planned.key)
    await expectSamePlans(document, {})
    await expectSamePlans(document, { standIn: aiStandIn })
  })

  it('for groups, and an embedded document layer with an AI step in it', async () => {
    await expectSame([
      createGroupStep([
        createSharpStep('flip'),
        createPixelLayerStep('image-b'),
      ]),
      createEmbeddedDocumentStep([
        createPixelLayerStep('image-a'),
        createAiStep(UPSCALE),
        createSharpStep('flop'),
      ]),
    ])
  })

  it('for document layers, nested, and one whose document is gone', async () => {
    const inner = await addDocument([
      createPixelLayerStep('image-b'),
      createAiStep(UPSCALE),
    ])
    const middle = await addDocument([createDocumentLayerStep(inner.id)])
    await expectSame([
      createDocumentLayerStep(middle.id),
      createDocumentLayerStep('doc-gone'),
    ])
  })

  it('for workflow layers, with an image of their own and without', async () => {
    const definition = workflowDefinition()
    const workflows = new MemoryWorkflowDao(memory)
    await workflows.insert({
      id: 'wf-1',
      ownerId: ANN,
      name: 'Workflow',
      definition: {
        ...definition,
        pipeline: {
          ...definition.pipeline,
          steps: [...definition.pipeline.steps, createSharpStep('flip')],
        } satisfies Pipeline,
      },
      revision: 0,
      detailsRevision: 0,
      historyCursor: 0,
      createdAt: NOW,
      updatedAt: NOW,
    })
    await expectSame([
      createWorkflowLayerStep('wf-1', 'image-a'),
      createWorkflowLayerStep('wf-1'),
      createWorkflowLayerStep('wf-gone'),
    ])
  })
})
