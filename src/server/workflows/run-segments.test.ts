import { describe, expect, it } from 'vitest'

import { AiToolId, WorkerPool } from '@/features/ai/ai-tools'
import { canvasOfSize } from '@/features/pipeline/canvas'
import {
  createAiStep,
  createPipeline,
  createSharpStep,
} from '@/features/pipeline/pipeline'
import type { PlanLookups } from '@/features/pipeline/plan/plan-pipeline'
import { SUBJECT_POSITION } from '@/features/smart-crop/subject-resize'

import type { AiEngine } from '../ai/ai-engine.ts'
import {
  AiToolRegistry,
  denoiseEntry,
  saliencyEntry,
} from '../ai/ai-tool-registry.ts'
import type { AiStepEngine } from '../ai/ai-engine.ts'
import { JobKind } from '../jobs/job-types.ts'
import { segmentJobSpec } from './run-jobs.ts'
import { runSegments } from './run-segments.ts'

const LOOKUPS: Omit<PlanLookups, 'aiResultPath'> = {
  source: async () => undefined,
  used: async () => undefined,
  painting: async () => undefined,
  lut: async () => undefined,
  depth: async () => undefined,
}
const SALIENCY = {
  tool: AiToolId.Saliency,
  settings: { model: 'u2net' },
} as const
const DENOISE = {
  tool: AiToolId.Denoise,
  settings: { model: 'scunet-real-psnr' },
} as const

const engine: AiStepEngine = {
  run: () => {
    throw new Error('Not run in this test.')
  },
  catalogue: async () => {
    throw new Error('Not asked in this test.')
  },
}

function outputOf(index: number): string {
  return `/work/${index}.png`
}

describe('what a workflow run does to each input picture', () => {
  it("runs a Subject (AI) resize's matte as AI work of its own, between drawing the picture before it and drawing the rest (AI tools decision 59)", async () => {
    const resize = createSharpStep('resize', {
      width: 10,
      height: 10,
      position: SUBJECT_POSITION,
    })
    const pipeline = createPipeline(canvasOfSize(20, 10), [
      createSharpStep('flip'),
      resize,
    ])

    const segments = await runSegments(pipeline, LOOKUPS, outputOf)

    expect(segments).toEqual([
      { kind: 'draw' },
      {
        kind: 'ai',
        stepId: resize.id,
        work: SALIENCY,
        key: expect.any(String),
      },
      { kind: 'draw' },
    ])
  })

  it('runs each AI step and each Subject (AI) resize in the order the picture is made', async () => {
    const denoise = createAiStep(DENOISE)
    const resize = createSharpStep('resize', {
      width: 10,
      height: 10,
      position: SUBJECT_POSITION,
    })
    const pipeline = createPipeline(canvasOfSize(20, 10), [denoise, resize])

    const segments = await runSegments(pipeline, LOOKUPS, outputOf)

    expect(
      segments.map((segment) =>
        segment.kind === 'ai' ? segment.work.tool : 'draw',
      ),
    ).toEqual(['draw', AiToolId.Denoise, 'draw', AiToolId.Saliency, 'draw'])
  })

  it("queues a matte's segment on the GPU, batched with others of the same model", () => {
    const registry = new AiToolRegistry([
      saliencyEntry(engine satisfies AiEngine),
      denoiseEntry(engine),
    ])
    const job = segmentJobSpec({
      runId: 'run-1',
      segment: { kind: 'ai', stepId: 's', work: SALIENCY, key: 'k' },
      index: 1,
      sourceId: 'src-1',
      input: '/work/0.png',
      registry,
    })
    expect(job.pool).toBe(WorkerPool.Gpu)
    expect(job.payload).toMatchObject({
      kind: JobKind.RunItem,
      tool: AiToolId.Saliency,
      batchKey: 'saliency:[["model","u2net"]]',
    })
  })
})
