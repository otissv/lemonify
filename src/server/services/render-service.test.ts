import { afterEach, beforeEach, describe, expect, it } from 'vitest'

import { AiToolId } from '@/features/ai/ai-tools'
import { ExportFormat } from '@/features/export/export-settings'
import { canvasOfSize } from '@/features/pipeline/canvas'
import {
  createAiStep,
  createPipeline,
  createSharpStep,
} from '@/features/pipeline/pipeline'
import { createPixelLayerStep } from '@/features/pipeline/layer-kinds'
import type { AiStep, PipelineStep } from '@/features/pipeline/pipeline'
import { CanvasSize, createWorkflow } from '@/features/workflows/workflow'
import {
  CANVAS_NODE_ID,
  INPUTS_NODE_ID,
} from '@/features/workflows/workflow-graph-layout'

import { ResultKind } from '../dao/result-dao.ts'
import {
  ConflictError,
  LimitError,
  NotFoundError,
  ValidationError,
} from '../errors.ts'
import { JobKind, JobState, isTerminal } from '../jobs/job-types.ts'
import { EngineTargetKind } from '../tools/image-engine.ts'
import { RenderKind } from '../tools/render-store.ts'
import { createTestApp } from '../testing/test-app.ts'
import type { TestApp } from '../testing/test-app.ts'
import type { JobView } from '@/features/jobs/job-view'

/** The fake AI engine writes `ai:` and the Job id (a UUID), so a User with this limit has room for exactly one. */
const FAKE_AI_RESULT_BYTES = 3 + 36
const SETTINGS = { model: 'm', scale: 4, iterations: 1, tta: false } as const
/** The size the fake image engine says every picture it makes has. */
const FAKE_PICTURE_SIZE = { width: 40, height: 30 }

let t: TestApp

beforeEach(async () => {
  t = await createTestApp()
})

afterEach(async () => {
  await t.close()
})

async function newDocument(actor = t.ann, colour?: string) {
  const source = await t.uploadImage(actor, colour)
  return t.app.documents.create(actor, source.id)
}

async function addStep(documentId: string, step: PipelineStep, actor = t.ann) {
  const view = await t.app.documents.get(actor, documentId)
  return t.app.documents.change(actor, documentId, view.revision, {
    type: 'add-step',
    step,
    index: view.pipeline.steps.length,
  })
}

async function finished(job: JobView, actor = t.ann): Promise<JobView> {
  const limit = Date.now() + 3000
  while (Date.now() < limit) {
    const current = await t.app.jobs.get(actor, job.id)
    if (isTerminal(current.state)) return current
    await new Promise((resolve) => setTimeout(resolve, 5))
  }
  throw new Error('The job did not finish in time.')
}

async function run(job: JobView, actor = t.ann): Promise<JobView> {
  await t.app.scheduler.start()
  return finished(job, actor)
}

describe('previews', () => {
  it('queues, renders and caches a preview of the Pipeline', async () => {
    const document = await newDocument()
    const blurred = await addStep(
      document.id,
      createSharpStep('blur', { sigma: 2 }),
    )
    const job = await t.app.renders.requestPreview(t.ann, document.id)
    expect(job).toMatchObject({
      kind: JobKind.Preview,
      state: JobState.Waiting,
    })

    const done = await run(job)
    expect(done.state).toBe(JobState.Done)
    if (done.result?.kind !== JobKind.Preview) throw new Error('wrong result')
    expect(done.result.pendingStepIds).toEqual([])
    const request = t.imageEngine.requests[0]
    expect(request?.target.kind).toBe(EngineTargetKind.Preview)
    expect(
      request?.steps.map((step) =>
        step.kind === 'sharp' ? step.op : step.kind,
      ),
    ).toEqual(['layer', 'blur'])

    const opened = await t.app.renders.fetch(
      t.ann,
      document.id,
      RenderKind.Preview,
      done.result.key,
    )
    expect(opened.mediaType).toBe('image/webp')
    expect(blurred.revision).toBe(1)
  })

  it('says how big the picture is before it was shrunk to the preview', async () => {
    const document = await newDocument()
    const done = await run(
      await t.app.renders.requestPreview(t.ann, document.id),
    )
    if (done.result?.kind !== JobKind.Preview) throw new Error('wrong result')
    expect(done.result).toMatchObject({ width: 40, height: 30 })
  })

  it('keeps the size with a cached render, so a second preview still has it', async () => {
    const document = await newDocument()
    await addStep(document.id, createSharpStep('flip'))
    const first = await run(
      await t.app.renders.requestPreview(t.ann, document.id),
    )
    const second = await finished(
      await t.app.renders.requestPreview(t.ann, document.id),
    )
    expect(t.imageEngine.requests).toHaveLength(1)
    expect(second.result).toMatchObject({ width: 40, height: 30 })
    expect(second.result).toEqual(first.result)
  })

  describe('before a step', () => {
    it('shows the picture the step acts on, made of the steps ahead of it', async () => {
      const document = await newDocument()
      const blur = createSharpStep('blur', { sigma: 2 })
      const extract = createSharpStep('extract', {
        left: 1,
        top: 1,
        width: 2,
        height: 2,
      })
      await addStep(document.id, blur)
      await addStep(document.id, extract)

      const done = await run(
        await t.app.renders.requestPreview(t.ann, document.id, {
          beforeStepId: extract.id,
        }),
      )

      expect(done.state).toBe(JobState.Done)
      expect(
        t.imageEngine.requests[0]?.steps.map((step) =>
          step.kind === 'sharp' ? step.op : step.kind,
        ),
      ).toEqual(['layer', 'blur'])
    })

    it('still reports every AI step waiting and every step left out, wherever they are', async () => {
      const document = await newDocument()
      const extract = createSharpStep('extract', {
        left: 0,
        top: 0,
        width: 2,
        height: 2,
      })
      const ai = createAiStep({ tool: AiToolId.Upscale, settings: SETTINGS })
      await addStep(document.id, extract)
      await addStep(document.id, ai)

      const done = await run(
        await t.app.renders.requestPreview(t.ann, document.id, {
          beforeStepId: extract.id,
        }),
      )

      if (done.result?.kind !== JobKind.Preview) throw new Error('wrong result')
      expect(done.result.pendingStepIds).toEqual([ai.id])
      expect(
        t.imageEngine.requests[0]?.steps.map((step) =>
          step.kind === 'sharp' ? step.op : step.kind,
        ),
      ).toEqual(['layer'])
    })

    it('shows the picture the step leaves when asked through it', async () => {
      const document = await newDocument()
      const blur = createSharpStep('blur', { sigma: 2 })
      const extract = createSharpStep('extract', {
        left: 1,
        top: 1,
        width: 2,
        height: 2,
      })
      const flip = createSharpStep('flip')
      await addStep(document.id, blur)
      await addStep(document.id, extract)
      await addStep(document.id, flip)

      const done = await run(
        await t.app.renders.requestPreview(t.ann, document.id, {
          throughStepId: extract.id,
        }),
      )

      expect(done.state).toBe(JobState.Done)
      expect(
        t.imageEngine.requests[0]?.steps.map((step) =>
          step.kind === 'sharp' ? step.op : step.kind,
        ),
      ).toEqual(['layer', 'blur', 'extract'])
    })

    it('refuses a step it does not have, and both ways of choosing one at once', async () => {
      const document = await newDocument()
      const blur = createSharpStep('blur')
      await addStep(document.id, blur)

      await expect(
        t.app.renders.requestPreview(t.ann, document.id, {
          throughStepId: 'missing',
        }),
      ).rejects.toBeInstanceOf(ValidationError)
      await expect(
        t.app.renders.requestPreview(t.ann, document.id, {
          beforeStepId: blur.id,
          throughStepId: blur.id,
        }),
      ).rejects.toBeInstanceOf(ValidationError)
    })

    it("asks again for another step's result, and returns the job already queued for the same step", async () => {
      const document = await newDocument()
      const first = createSharpStep('blur')
      const second = createSharpStep('flip')
      await addStep(document.id, first)
      await addStep(document.id, second)

      const one = await t.app.renders.requestPreview(t.ann, document.id, {
        throughStepId: first.id,
      })
      const again = await t.app.renders.requestPreview(t.ann, document.id, {
        throughStepId: first.id,
      })
      const other = await t.app.renders.requestPreview(t.ann, document.id, {
        throughStepId: second.id,
      })

      expect(again.id).toBe(one.id)
      expect(other.id).not.toBe(one.id)
      expect((await t.app.jobs.get(t.ann, one.id)).state).toBe(
        JobState.Cancelled,
      )
    })

    it('is a different job from the picture before the same step', async () => {
      const document = await newDocument()
      const blur = createSharpStep('blur')
      await addStep(document.id, blur)

      const before = await t.app.renders.requestPreview(t.ann, document.id, {
        beforeStepId: blur.id,
      })
      const through = await t.app.renders.requestPreview(t.ann, document.id, {
        throughStepId: blur.id,
      })

      expect(through.id).not.toBe(before.id)
      expect((await t.app.jobs.get(t.ann, before.id)).state).toBe(
        JobState.Cancelled,
      )
    })

    it('refuses a step the Document does not have', async () => {
      const document = await newDocument()
      await expect(
        t.app.renders.requestPreview(t.ann, document.id, {
          beforeStepId: 'missing',
        }),
      ).rejects.toBeInstanceOf(ValidationError)
    })

    it('is a different picture from the whole one, and from that before another step', async () => {
      const document = await newDocument()
      const first = createSharpStep('blur', { sigma: 2 })
      const second = createSharpStep('flip')
      await addStep(document.id, first)
      await addStep(document.id, second)

      const whole = await t.app.renders.requestPreview(t.ann, document.id)
      const beforeFirst = await t.app.renders.requestPreview(
        t.ann,
        document.id,
        { beforeStepId: first.id },
      )
      const again = await t.app.renders.requestPreview(t.ann, document.id, {
        beforeStepId: first.id,
      })
      const beforeSecond = await t.app.renders.requestPreview(
        t.ann,
        document.id,
        { beforeStepId: second.id },
      )

      expect(beforeFirst.id).not.toBe(whole.id)
      expect(again.id).toBe(beforeFirst.id)
      expect(beforeSecond.id).not.toBe(beforeFirst.id)
      expect((await t.app.jobs.get(t.ann, whole.id)).state).toBe(
        JobState.Cancelled,
      )
      expect((await t.app.jobs.get(t.ann, beforeFirst.id)).state).toBe(
        JobState.Cancelled,
      )
    })
  })

  it('reuses a cached render instead of rendering again', async () => {
    const document = await newDocument()
    await addStep(document.id, createSharpStep('flip'))
    const first = await run(
      await t.app.renders.requestPreview(t.ann, document.id),
    )
    const second = await finished(
      await t.app.renders.requestPreview(t.ann, document.id),
    )
    expect(second.state).toBe(JobState.Done)
    expect(t.imageEngine.requests).toHaveLength(1)
    expect(first.result).toEqual(second.result)
  })

  it('returns the queued Job when the same revision is asked for twice', async () => {
    const document = await newDocument()
    const a = await t.app.renders.requestPreview(t.ann, document.id)
    const b = await t.app.renders.requestPreview(t.ann, document.id)
    expect(b.id).toBe(a.id)
  })

  it('drops an older queued preview when the Document has moved on (latest wins)', async () => {
    const document = await newDocument()
    const older = await t.app.renders.requestPreview(t.ann, document.id)
    await addStep(document.id, createSharpStep('flip'))
    const newer = await t.app.renders.requestPreview(t.ann, document.id)
    expect(newer.id).not.toBe(older.id)
    expect((await t.app.jobs.get(t.ann, older.id)).state).toBe(
      JobState.Cancelled,
    )
    expect((await run(newer)).state).toBe(JobState.Done)
  })

  it('cancels a preview whose Document changed before it started', async () => {
    const document = await newDocument()
    const job = await t.app.renders.requestPreview(t.ann, document.id)
    await addStep(document.id, createSharpStep('flip'))
    expect((await run(job)).state).toBe(JobState.Cancelled)
    expect(t.imageEngine.requests).toHaveLength(0)
  })

  it('draws the steps after an AI step that has not run on its stand-in, and says it waits (decisions 6 and 7)', async () => {
    const document = await newDocument()
    await addStep(document.id, createSharpStep('flip'))
    const ai = createAiStep({ tool: AiToolId.Upscale, settings: SETTINGS })
    await addStep(document.id, ai)
    await addStep(document.id, createSharpStep('flop'))
    const done = await run(
      await t.app.renders.requestPreview(t.ann, document.id),
    )
    if (done.result?.kind !== JobKind.Preview) throw new Error('wrong result')
    expect(done.result.pendingStepIds).toEqual([ai.id])
    const steps = t.imageEngine.requests[0]?.steps ?? []
    expect(
      steps.map((step) => (step.kind === 'sharp' ? step.op : step.kind)),
    ).toEqual(['layer', 'flip', 'scale', 'flop'])
    expect(steps[2]).toEqual({ kind: 'scale', factor: SETTINGS.scale })
  })

  it('reports a step that is not set up and still renders the rest', async () => {
    const document = await newDocument()
    const incomplete = createSharpStep('extract')
    await addStep(document.id, incomplete)
    await addStep(document.id, createSharpStep('flip'))
    const done = await run(
      await t.app.renders.requestPreview(t.ann, document.id),
    )
    if (done.result?.kind !== JobKind.Preview) throw new Error('wrong result')
    expect(done.result.problems.map(({ stepId }) => stepId)).toEqual([
      incomplete.id,
    ])
    expect(
      t.imageEngine.requests[0]?.steps.map((step) =>
        step.kind === 'sharp' ? step.op : step.kind,
      ),
    ).toEqual(['layer', 'flip'])
  })

  it('fails a preview in plain words when the engine breaks, and logs the detail', async () => {
    const document = await newDocument()
    t.imageEngine.failWith = new Error('boom /secret/path')
    const done = await run(
      await t.app.renders.requestPreview(t.ann, document.id),
    )
    expect(done.state).toBe(JobState.Failed)
    expect(done.error).toBe('The job failed unexpectedly.')
    expect(JSON.stringify(t.logger.lines)).toContain('boom')
  })
})

describe('what the browser plans from (section 3 of the browser preview to-do)', () => {
  it('gives the owner every image, document and AI result their document’s plan reads', async () => {
    const source = await t.uploadImage(t.ann)
    const document = await t.app.documents.create(t.ann, source.id)
    const ai = createAiStep({ tool: AiToolId.Upscale, settings: SETTINGS })
    await addStep(document.id, ai)

    const inputs = await t.app.renders.planInputs(t.ann, document.id)

    expect(inputs.images).toEqual({
      [source.id]: {
        contentHash: source.contentHash,
        width: source.width,
        height: source.height,
      },
    })
    expect(Object.values(inputs.aiResults)).toEqual([false])
    await expect(
      t.app.renders.planInputs(t.bob, document.id),
    ).rejects.toBeInstanceOf(NotFoundError)
  })

  it('answers one thing at a time for the User, and another User’s image as gone', async () => {
    const source = await t.uploadImage(t.ann)

    expect(
      await t.app.renders.planInput(t.ann, { kind: 'image', id: source.id }),
    ).toMatchObject({
      images: { [source.id]: { contentHash: source.contentHash } },
    })
    expect(
      await t.app.renders.planInput(t.bob, { kind: 'image', id: source.id }),
    ).toMatchObject({ images: { [source.id]: null } })
  })
})

describe('thumbnails', () => {
  it('makes the pictures of the steps after an AI step that has not run, on its stand-in (decision 6)', async () => {
    const document = await newDocument()
    const ai = createAiStep({ tool: AiToolId.Upscale, settings: SETTINGS })
    const flip = createSharpStep('flip')
    await addStep(document.id, ai)
    await addStep(document.id, flip)
    const done = await run(
      await t.app.renders.requestThumbnails(t.ann, document.id),
    )
    if (done.result?.kind !== JobKind.Thumbnail) throw new Error('wrong result')
    const after = done.result.thumbnails.find(
      ({ stepId }) => stepId === flip.id,
    )
    expect(after?.key).toMatch(/^[0-9a-f]{64}$/)
    const drawn = t.imageEngine.requests.at(-1)?.steps ?? []
    expect(drawn.map((step) => step.kind)).toEqual(['layer', 'scale', 'sharp'])
  })

  it('makes a picture after each step, and none for a switched-off step', async () => {
    const document = await newDocument()
    const first = createSharpStep('flip')
    const second = { ...createSharpStep('flop'), enabled: false }
    await addStep(document.id, first)
    await addStep(document.id, second)
    const done = await run(
      await t.app.renders.requestThumbnails(t.ann, document.id),
    )
    if (done.result?.kind !== JobKind.Thumbnail) throw new Error('wrong result')
    const [open, one, two] = done.result.thumbnails
    expect(open?.key).toMatch(/^[0-9a-f]{64}$/)
    expect(one?.stepId).toBe(first.id)
    expect(one?.key).toMatch(/^[0-9a-f]{64}$/)
    expect(two).toEqual({ stepId: second.id, key: null })
    expect(
      (
        await t.app.renders.fetch(
          t.ann,
          document.id,
          RenderKind.Thumbnail,
          one?.key ?? '',
        )
      ).mediaType,
    ).toBe('image/webp')
  })
})

describe('thumbnails that cannot be made', () => {
  it('are left without a picture, and the Job still finishes', async () => {
    const document = await newDocument()
    await addStep(document.id, createSharpStep('flip'))
    t.imageEngine.failWith = new Error('boom')

    const done = await run(
      await t.app.renders.requestThumbnails(t.ann, document.id),
    )

    expect(done.state).toBe(JobState.Done)
    if (done.result?.kind !== JobKind.Thumbnail) throw new Error('wrong result')
    expect(
      done.result.thumbnails.every(
        ({ key, size }) => key === null && size === undefined,
      ),
    ).toBe(true)
    expect(
      t.logger.lines.some(({ message }) =>
        message.includes('small picture could not be made'),
      ),
    ).toBe(true)
  })
})

describe('thumbnails before a step', () => {
  it('makes a picture of what each asked-for step acts on, apart from the pictures after the steps', async () => {
    const document = await newDocument()
    const first = createSharpStep('flip')
    const extract = createSharpStep('extract', {
      left: 0,
      top: 0,
      width: 2,
      height: 2,
    })
    await addStep(document.id, first)
    await addStep(document.id, extract)

    const done = await run(
      await t.app.renders.requestThumbnails(t.ann, document.id, {
        stepIds: [first.id],
        beforeStepIds: [extract.id, first.id],
      }),
    )

    if (done.result?.kind !== JobKind.Thumbnail) throw new Error('wrong result')
    expect(done.result.thumbnails).toEqual([
      {
        stepId: first.id,
        key: expect.stringMatching(/^[0-9a-f]{64}$/),
        size: FAKE_PICTURE_SIZE,
      },
      {
        stepId: extract.id,
        key: expect.stringMatching(/^[0-9a-f]{64}$/),
        before: true,
        size: FAKE_PICTURE_SIZE,
      },
      {
        stepId: first.id,
        key: expect.stringMatching(/^[0-9a-f]{64}$/),
        before: true,
        size: FAKE_PICTURE_SIZE,
      },
    ])
    const [, beforeExtract, beforeFirst] = done.result.thumbnails
    expect(beforeExtract?.key).not.toBe(beforeFirst?.key)
  })

  it('is shown even when the step is switched off, and refuses a step the document does not have', async () => {
    const document = await newDocument()
    const off = { ...createSharpStep('extract'), enabled: false }
    await addStep(document.id, off)

    const done = await run(
      await t.app.renders.requestThumbnails(t.ann, document.id, {
        stepIds: [],
        beforeStepIds: [off.id],
      }),
    )
    if (done.result?.kind !== JobKind.Thumbnail) throw new Error('wrong result')
    expect(done.result.thumbnails[0]?.key).toMatch(/^[0-9a-f]{64}$/)

    await expect(
      t.app.renders.requestThumbnails(t.ann, document.id, {
        beforeStepIds: ['missing'],
      }),
    ).rejects.toBeInstanceOf(ValidationError)
  })
})

describe('server-only pictures as tiles (decision 36 of the browser preview to-do)', () => {
  it('keeps the picture through each asked-for step at full size as tiles, under the key the browser plans it by', async () => {
    const document = await newDocument()
    const first = createSharpStep('flip')
    const second = createSharpStep('flop')
    await addStep(document.id, first)
    await addStep(document.id, second)

    const done = await run(
      await t.app.renders.requestThumbnails(t.ann, document.id, {
        stepIds: [],
        tileStepIds: [first.id],
      }),
    )
    const tiles = await run(
      await t.app.renders.requestPictureTiles(t.ann, document.id, {
        throughStepId: first.id,
      }),
    )

    if (done.result?.kind !== JobKind.Thumbnail) throw new Error('wrong result')
    if (tiles.result?.kind !== JobKind.Preview) throw new Error('wrong result')
    expect(done.result.thumbnails).toEqual([])
    expect(done.result.tiles).toEqual([
      { stepId: first.id, key: tiles.result.key, size: FAKE_PICTURE_SIZE },
    ])
  })

  it('refuses a step the document does not have', async () => {
    const document = await newDocument()
    await addStep(document.id, createSharpStep('flip'))

    await expect(
      t.app.renders.requestThumbnails(t.ann, document.id, {
        tileStepIds: ['missing'],
      }),
    ).rejects.toBeInstanceOf(ValidationError)
  })

  it('leaves out a picture that cannot be made, and the Job still finishes', async () => {
    const document = await newDocument()
    const flip = createSharpStep('flip')
    await addStep(document.id, flip)
    t.imageEngine.failWith = new Error('boom')

    const done = await run(
      await t.app.renders.requestThumbnails(t.ann, document.id, {
        stepIds: [],
        tileStepIds: [flip.id],
      }),
    )

    expect(done.state).toBe(JobState.Done)
    if (done.result?.kind !== JobKind.Thumbnail) throw new Error('wrong result')
    expect(done.result.tiles).toEqual([])
  })

  it('queues a new Job for other pictures of the same revision, leaving the first to finish for the tab that asked for it', async () => {
    const document = await newDocument()
    const flip = createSharpStep('flip')
    await addStep(document.id, flip)

    const all = await t.app.renders.requestThumbnails(t.ann, document.id)
    const again = await t.app.renders.requestThumbnails(t.ann, document.id)
    const fewer = await t.app.renders.requestThumbnails(t.ann, document.id, {
      stepIds: [],
      tileStepIds: [flip.id],
    })
    const allAgain = await t.app.renders.requestThumbnails(t.ann, document.id)

    expect(again.id).toBe(all.id)
    expect(fewer.id).not.toBe(all.id)
    expect(allAgain.id).toBe(all.id)
    expect((await t.app.jobs.get(t.ann, all.id)).state).not.toBe(
      JobState.Cancelled,
    )
    expect((await t.app.jobs.get(t.ann, fewer.id)).state).not.toBe(
      JobState.Cancelled,
    )
  })

  it('cancels the small pictures of an older revision when the document changed', async () => {
    const document = await newDocument()
    await addStep(document.id, createSharpStep('flip'))
    const before = await t.app.renders.requestThumbnails(t.ann, document.id)

    await addStep(document.id, createSharpStep('flop'))
    const after = await t.app.renders.requestThumbnails(t.ann, document.id)

    expect(after.id).not.toBe(before.id)
    expect((await t.app.jobs.get(t.ann, before.id)).state).toBe(
      JobState.Cancelled,
    )
  })
})

describe('AI steps', () => {
  it('runs an AI step, keeps its output as a Result and uses it for the next preview', async () => {
    const document = await newDocument()
    await addStep(document.id, createSharpStep('flip'))
    const ai = createAiStep({ tool: AiToolId.Upscale, settings: SETTINGS })
    await addStep(document.id, ai)
    await addStep(document.id, createSharpStep('flop'))

    const done = await run(
      await t.app.renders.requestAiStep(t.ann, document.id, ai.id),
    )
    expect(done.state).toBe(JobState.Done)
    if (done.result?.kind !== JobKind.AiStep) throw new Error('wrong result')
    const stored = await t.app.results.get(t.ann, done.result.resultId)
    expect(stored).toMatchObject({
      kind: ResultKind.AiStep,
      documentId: document.id,
      stepId: ai.id,
      mediaType: 'image/png',
    })
    expect(t.aiEngine.batches).toHaveLength(1)
    expect(t.aiEngine.batches[0]?.settings).toEqual(SETTINGS)
    // the Sharp step before the AI step was applied first
    expect(t.imageEngine.requests[0]?.target.kind).toBe(
      EngineTargetKind.Intermediate,
    )

    const preview = await finished(
      await t.app.renders.requestPreview(t.ann, document.id),
    )
    if (preview.result?.kind !== JobKind.Preview)
      throw new Error('wrong result')
    expect(preview.result.pendingStepIds).toEqual([])
    const request = t.imageEngine.requests.at(-1)
    expect(request?.input).toMatchObject({
      kind: 'file',
      path: expect.stringContaining('results'),
    })
    expect(
      request?.steps.map((step) =>
        step.kind === 'sharp' ? step.op : step.kind,
      ),
    ).toEqual(['flop'])
  })

  it('refuses a step that is not an enabled AI step', async () => {
    const document = await newDocument()
    const blur = createSharpStep('blur', { sigma: 1 })
    await addStep(document.id, blur)
    await expect(
      t.app.renders.requestAiStep(t.ann, document.id, blur.id),
    ).rejects.toBeInstanceOf(ValidationError)
    await expect(
      t.app.renders.requestAiStep(t.ann, document.id, 'missing'),
    ).rejects.toBeInstanceOf(ValidationError)
  })

  it('makes the earlier AI step run first', async () => {
    const document = await newDocument()
    const first = createAiStep({ tool: AiToolId.Upscale, settings: SETTINGS })
    const second = createAiStep({
      tool: AiToolId.Upscale,
      settings: { ...SETTINGS, scale: 2 },
    })
    await addStep(document.id, first)
    await addStep(document.id, second)
    await expect(
      t.app.renders.requestAiStep(t.ann, document.id, second.id),
    ).rejects.toThrow('Run the earlier AI steps first.')
  })

  it('refuses to run a step again once it has a Result', async () => {
    const document = await newDocument()
    const ai = createAiStep({ tool: AiToolId.Upscale, settings: SETTINGS })
    await addStep(document.id, ai)
    await run(await t.app.renders.requestAiStep(t.ann, document.id, ai.id))
    await expect(
      t.app.renders.requestAiStep(t.ann, document.id, ai.id),
    ).rejects.toBeInstanceOf(ConflictError)
  })

  it('returns the queued Job when the step is asked for twice', async () => {
    const document = await newDocument()
    const ai = createAiStep({ tool: AiToolId.Upscale, settings: SETTINGS })
    await addStep(document.id, ai)
    const a = await t.app.renders.requestAiStep(t.ann, document.id, ai.id)
    const b = await t.app.renders.requestAiStep(t.ann, document.id, ai.id)
    expect(b.id).toBe(a.id)
  })

  it('fails the Job, with the engine’s message, when the model fails', async () => {
    const document = await newDocument()
    const ai = createAiStep({ tool: AiToolId.Upscale, settings: SETTINGS })
    await addStep(document.id, ai)
    t.aiEngine.failWith = new Error('The GPU ran out of memory')
    const done = await run(
      await t.app.renders.requestAiStep(t.ann, document.id, ai.id),
    )
    expect(done.state).toBe(JobState.Failed)
    expect(done.error).toBe('The GPU ran out of memory')
    expect(await t.app.results.kept(t.ann)).toEqual([])
  })

  it('runs waiting steps that share a model as one batch', async () => {
    const docs = await Promise.all([
      newDocument(t.ann, '#111111'),
      newDocument(t.ann, '#222222'),
    ])
    const steps: AiStep[] = []
    for (const document of docs) {
      const ai = createAiStep({ tool: AiToolId.Upscale, settings: SETTINGS })
      steps.push(ai)
      await addStep(document.id, ai)
    }
    let release: () => void = () => {}
    t.aiEngine.gate = new Promise<void>((resolve) => {
      release = resolve
    })
    const jobs: JobView[] = []
    for (const [index, document] of docs.entries()) {
      jobs.push(
        await t.app.renders.requestAiStep(
          t.ann,
          document.id,
          steps[index]?.id ?? '',
        ),
      )
    }
    release()
    for (const job of jobs) expect((await run(job)).state).toBe(JobState.Done)
    expect(t.aiEngine.batches).toHaveLength(1)
    expect(t.aiEngine.batches[0]?.requests).toHaveLength(2)
  })

  it('refuses when the User has used up their Result storage', async () => {
    await t.close()
    t = await createTestApp({
      LEMONIFY_MAX_RESULT_BYTES_PER_USER: String(FAKE_AI_RESULT_BYTES),
    })
    const document = await newDocument()
    const ai = createAiStep({ tool: AiToolId.Upscale, settings: SETTINGS })
    await addStep(document.id, ai)
    const first = await run(
      await t.app.renders.requestAiStep(t.ann, document.id, ai.id),
    )
    expect(first.state).toBe(JobState.Done)
    const next = createAiStep({
      tool: AiToolId.Upscale,
      settings: { ...SETTINGS, scale: 2 },
    })
    await addStep(document.id, next)
    await expect(
      t.app.renders.requestAiStep(t.ann, document.id, next.id),
    ).rejects.toBeInstanceOf(LimitError)
  })

  it('clears the Results the current Pipeline no longer uses and keeps the rest', async () => {
    const document = await newDocument()
    const ai = createAiStep({ tool: AiToolId.Upscale, settings: SETTINGS })
    await addStep(document.id, ai)
    await run(await t.app.renders.requestAiStep(t.ann, document.id, ai.id))
    const view = await t.app.documents.get(t.ann, document.id)
    await t.app.documents.change(t.ann, document.id, view.revision, {
      type: 'set-settings',
      stepId: ai.id,
      tool: AiToolId.Upscale,
      settings: { ...SETTINGS, scale: 2 },
    })
    await finished(await t.app.renders.requestAiStep(t.ann, document.id, ai.id))
    expect(await t.app.results.kept(t.ann)).toHaveLength(2)

    expect(await t.app.renders.clearUnusedResults(t.ann, document.id)).toEqual({
      removed: 1,
    })
    const left = await t.app.results.kept(t.ann)
    expect(left).toHaveLength(1)
    expect(left[0]?.stepId).toBe(ai.id)
    expect((await t.app.activity.list(t.ann)).items).toEqual([])
  })

  it('keeps in the activity that several Results were cleared together', async () => {
    const document = await newDocument()
    const ai = createAiStep({ tool: AiToolId.Upscale, settings: SETTINGS })
    await addStep(document.id, ai)
    for (const scale of [2, 3, 4] as const) {
      const { revision } = await t.app.documents.get(t.ann, document.id)
      await t.app.documents.change(t.ann, document.id, revision, {
        type: 'set-settings',
        stepId: ai.id,
        tool: AiToolId.Upscale,
        settings: { ...SETTINGS, scale },
      })
      await run(await t.app.renders.requestAiStep(t.ann, document.id, ai.id))
    }
    await t.app.renders.clearUnusedResults(t.ann, document.id)
    expect((await t.app.activity.list(t.ann)).items).toMatchObject([
      {
        event: { action: 'deleted', kind: 'result', count: 2 },
        through: 'command-line',
      },
    ])
  })
})

describe('exports', () => {
  const JPEG = {
    format: ExportFormat.Jpeg,
    options: { quality: 70 },
    keepMetadata: false,
  }

  it('exports the whole Pipeline as a Result the User can download', async () => {
    const document = await newDocument()
    await addStep(document.id, createSharpStep('flip'))
    const done = await run(
      await t.app.renders.requestExport(t.ann, document.id, {
        settings: JPEG,
        width: 300,
      }),
    )
    expect(done.state).toBe(JobState.Done)
    if (done.result?.kind !== JobKind.Export) throw new Error('wrong result')
    const stored = await t.app.results.get(t.ann, done.result.resultId)
    expect(stored).toMatchObject({
      kind: ResultKind.Export,
      documentId: document.id,
    })
    expect(stored.fileName).toBe('cat.webp')
    const request = t.imageEngine.requests[0]
    expect(request?.target).toMatchObject({
      kind: EngineTargetKind.Export,
      width: 300,
    })
    const opened = await t.app.results.open(t.ann, stored.id)
    expect(opened.fileName).toBe('cat.webp')
  })

  it("writes the original picture's caption into the export as its alt text (AI tools decision 90)", async () => {
    const document = await newDocument()
    const view = await t.app.documents.get(t.ann, document.id)
    const sourceId = view.source?.id
    if (sourceId === undefined) throw new Error('The document has no picture.')
    await t.app.captions.write(t.ann, sourceId, {
      revision: null,
      text: 'A grey cat on a mat.',
    })
    const done = await run(
      await t.app.renders.requestExport(t.ann, document.id, { settings: JPEG }),
    )
    expect(done.state).toBe(JobState.Done)
    const exported = t.imageEngine.requests.find(
      ({ target }) => target.kind === EngineTargetKind.Export,
    )
    expect(exported?.target).toMatchObject({ altText: 'A grey cat on a mat.' })
  })

  it('refuses before queueing when the options are not valid for the format', async () => {
    const document = await newDocument()
    await expect(
      t.app.renders.requestExport(t.ann, document.id, {
        settings: {
          ...JPEG,
          options: { quality: 500 },
        },
      }),
    ).rejects.toBeInstanceOf(ValidationError)
  })

  it('refuses while an AI step has not run, or a step is not set up', async () => {
    const document = await newDocument()
    await addStep(
      document.id,
      createAiStep({ tool: AiToolId.Upscale, settings: SETTINGS }),
    )
    await expect(
      t.app.renders.requestExport(t.ann, document.id, { settings: JPEG }),
    ).rejects.toThrow('Run the AI steps before exporting.')
    const other = await newDocument(t.ann, '#abcdef')
    await addStep(other.id, createSharpStep('extract'))
    await expect(
      t.app.renders.requestExport(t.ann, other.id, { settings: JPEG }),
    ).rejects.toThrow(/Needs/)
  })
})

describe('the document’s image and layers', () => {
  it('previews the image the document’s image was replaced with', async () => {
    const first = await t.uploadImage(t.ann, '#ff0000')
    const second = await t.uploadImage(t.ann, '#0000ff')
    const document = await t.app.documents.create(t.ann, first.id)
    const [open] = document.pipeline.steps
    if (open === undefined) throw new Error('no step')
    await t.app.documents.change(t.ann, document.id, document.revision, {
      type: 'set-image',
      stepId: open.id,
      sourceId: second.id,
    })

    const done = await run(
      await t.app.renders.requestPreview(t.ann, document.id),
    )

    expect(done.state).toBe(JobState.Done)
  })

  it('sends a layer to the engine in its place among the steps, with its image as a file', async () => {
    const document = await newDocument()
    const top = await t.uploadImage(t.ann, '#00ff00', 'top.png')
    const layer = {
      ...createPixelLayerStep(top.id),
      opacity: 40,
      blend: 'multiply' as const,
    }
    await addStep(document.id, createSharpStep('blur', { sigma: 2 }))
    await addStep(document.id, layer)

    const done = await run(
      await t.app.renders.requestPreview(t.ann, document.id),
    )

    expect(done.state).toBe(JobState.Done)
    const steps = t.imageEngine.requests[0]?.steps
    expect(
      steps?.map((step) => (step.kind === 'sharp' ? step.op : step.kind)),
    ).toEqual(['layer', 'blur', 'layer'])
    expect(steps?.[2]).toMatchObject({
      kind: 'layer',
      opacity: 40,
      blend: 'multiply',
      path: await t.app.sources.pathOf(t.ann, top.id),
    })
  })

  it('leaves an empty layer out of the picture, and gives it no small picture', async () => {
    const document = await newDocument()
    const empty = createPixelLayerStep()
    await addStep(document.id, empty)

    const preview = await run(
      await t.app.renders.requestPreview(t.ann, document.id),
    )
    if (preview.result?.kind !== JobKind.Preview)
      throw new Error('wrong result')
    expect(preview.result.problems).toEqual([])
    expect(
      t.imageEngine.requests[0]?.steps.map((step) =>
        step.kind === 'sharp' ? step.op : step.kind,
      ),
    ).toEqual(['layer'])

    const thumbnails = await run(
      await t.app.renders.requestThumbnails(t.ann, document.id),
    )
    if (thumbnails.result?.kind !== JobKind.Thumbnail) {
      throw new Error('wrong result')
    }
    expect(
      thumbnails.result.thumbnails.find(({ stepId }) => stepId === empty.id),
    ).toEqual({ stepId: empty.id, key: null })
  })

  it('thumbnails a layer as its own image', async () => {
    const document = await newDocument()
    const top = await t.uploadImage(t.ann, '#00ff00', 'top.png')
    const layer = createPixelLayerStep(top.id)
    await addStep(document.id, layer)

    const job = await t.app.renders.requestThumbnails(t.ann, document.id)
    const done = await run(job)

    if (done.result?.kind !== JobKind.Thumbnail) throw new Error('wrong result')
    const thumbnail = done.result.thumbnails.find(
      ({ stepId }) => stepId === layer.id,
    )
    expect(thumbnail?.key).not.toBeNull()
    const request = t.imageEngine.requests.at(-1)
    expect(request?.input).toMatchObject({
      kind: 'canvas',
      canvas: { width: 8, height: 6 },
    })
    expect(request?.steps).toMatchObject([
      { kind: 'layer', path: await t.app.sources.pathOf(t.ann, top.id) },
    ])
  })
})

describe('ownership', () => {
  it('treats another User’s Document as missing for every request', async () => {
    const document = await newDocument(t.ann)
    const ai = createAiStep({ tool: AiToolId.Upscale, settings: SETTINGS })
    await addStep(document.id, ai)
    const requests = [
      t.app.renders.requestPreview(t.bob, document.id),
      t.app.renders.requestPictureTiles(t.bob, document.id),
      t.app.renders.pictureInfo(t.bob, document.id, 'a'.repeat(64)),
      t.app.renders.pictureTile(t.bob, document.id, 'a'.repeat(64), '0_0_0'),
      t.app.renders.requestThumbnails(t.bob, document.id),
      t.app.renders.requestAiStep(t.bob, document.id, ai.id),
      t.app.renders.requestExport(t.bob, document.id, {
        settings: {
          format: ExportFormat.Png,
          options: {},
          keepMetadata: false,
        },
      }),
      t.app.renders.fetch(
        t.bob,
        document.id,
        RenderKind.Preview,
        'a'.repeat(64),
      ),
      t.app.renders.clearUnusedResults(t.bob, document.id),
    ]
    await Promise.all(
      requests.map((request) =>
        expect(request).rejects.toBeInstanceOf(NotFoundError),
      ),
    )
  })

  it('never shows one User’s Job or Result to another', async () => {
    const document = await newDocument(t.ann)
    const job = await run(
      await t.app.renders.requestPreview(t.ann, document.id),
    )
    await expect(t.app.jobs.get(t.bob, job.id)).rejects.toBeInstanceOf(
      NotFoundError,
    )
  })
})

describe('the full-size picture the browser engines draw on (decisions 5 and 27)', () => {
  it('is made as tiles through the step asked for, with the size of the picture itself', async () => {
    const document = await newDocument()
    const blurred = await addStep(
      document.id,
      createSharpStep('blur', { sigma: 2 }),
    )
    const [blur] = blurred.pipeline.steps.slice(-1)
    if (blur === undefined) throw new Error('No step.')

    const job = await t.app.renders.requestPictureTiles(t.ann, document.id, {
      throughStepId: blur.id,
    })
    expect(job.kind).toBe(JobKind.Preview)
    const done = await run(job)

    if (done.result?.kind !== JobKind.Preview) throw new Error('wrong result')
    expect(done.result).toMatchObject(FAKE_PICTURE_SIZE)
    expect(t.imageEngine.requests[0]?.target.kind).toBe(EngineTargetKind.Tiles)
    expect(
      await t.app.renders.pictureInfo(t.ann, document.id, done.result.key),
    ).toEqual({ ...FAKE_PICTURE_SIZE, tileSize: 512 })
    const tile = await t.app.renders.pictureTile(
      t.ann,
      document.id,
      done.result.key,
      '0_0_0',
    )
    expect(tile.mediaType).toBe('image/webp')
  })

  it('neither replaces the preview shown on the page nor is replaced by it', async () => {
    const document = await newDocument()
    const preview = await t.app.renders.requestPreview(t.ann, document.id)
    const tiles = await t.app.renders.requestPictureTiles(t.ann, document.id)
    expect(tiles.id).not.toBe(preview.id)
    expect(
      (await t.app.renders.requestPictureTiles(t.ann, document.id)).id,
    ).toBe(tiles.id)
    expect((await t.app.renders.requestPreview(t.ann, document.id)).id).toBe(
      preview.id,
    )

    expect((await run(preview)).state).toBe(JobState.Done)
    expect((await finished(tiles)).state).toBe(JobState.Done)
  })

  it('refuses a step it does not have, and both ways of choosing one at once', async () => {
    const document = await newDocument()
    await expect(
      t.app.renders.requestPictureTiles(t.ann, document.id, {
        throughStepId: 'missing',
      }),
    ).rejects.toBeInstanceOf(ValidationError)
    await expect(
      t.app.renders.requestPictureTiles(t.ann, document.id, {
        beforeStepId: 'a',
        throughStepId: 'b',
      }),
    ).rejects.toBeInstanceOf(ValidationError)
  })

  it('does not find a picture that was never made, a key that is not a hash, or a tile it does not have', async () => {
    const document = await newDocument()
    const first = '0_0_0'
    for (const key of ['b'.repeat(64), '../etc/passwd']) {
      await expect(
        t.app.renders.pictureInfo(t.ann, document.id, key),
      ).rejects.toBeInstanceOf(NotFoundError)
      await expect(
        t.app.renders.pictureTile(t.ann, document.id, key, first),
      ).rejects.toBeInstanceOf(NotFoundError)
    }
    const done = await run(
      await t.app.renders.requestPictureTiles(t.ann, document.id),
    )
    if (done.result?.kind !== JobKind.Preview) throw new Error('wrong result')
    await expect(
      t.app.renders.pictureTile(t.ann, document.id, done.result.key, '0_1_0'),
    ).rejects.toBeInstanceOf(NotFoundError)
  })
})

describe('fetch', () => {
  it('does not find a render that was never made, or a key that is not a hash', async () => {
    const document = await newDocument()
    await expect(
      t.app.renders.fetch(
        t.ann,
        document.id,
        RenderKind.Preview,
        'b'.repeat(64),
      ),
    ).rejects.toBeInstanceOf(NotFoundError)
    await expect(
      t.app.renders.fetch(
        t.ann,
        document.id,
        RenderKind.Preview,
        '../etc/passwd',
      ),
    ).rejects.toBeInstanceOf(NotFoundError)
  })
})

describe('workflow thumbnails', () => {
  it('makes a picture under each node and does not run AI', async () => {
    const source = await t.uploadImage(t.ann)
    const { pipeline, output } = createWorkflow('Thumb')
    const layer = pipeline.steps[0]
    if (layer === undefined) throw new Error('missing layer')
    const sharpen = createSharpStep('sharpen')
    const ai = createAiStep({ tool: AiToolId.Upscale, settings: SETTINGS })
    const definition = {
      pipeline: createPipeline(canvasOfSize(40, 30), [layer, sharpen, ai]),
      canvasSize: CanvasSize.Fixed,
      inputs: [source.id],
      output,
    }
    const workflow = await t.app.workflows.create(t.ann, 'Thumb', definition)
    const queued = await t.app.renders.requestWorkflowThumbnails(
      t.ann,
      workflow.id,
    )
    const done = await run(queued)
    if (done.result?.kind !== JobKind.WorkflowThumbnail) {
      throw new Error('wrong result')
    }
    const canvasThumb = done.result.thumbnails.find(
      ({ stepId }) => stepId === CANVAS_NODE_ID,
    )
    const inputsThumb = done.result.thumbnails.find(
      ({ stepId }) => stepId === INPUTS_NODE_ID,
    )
    const sharpenThumb = done.result.thumbnails.find(
      ({ stepId }) => stepId === sharpen.id,
    )
    const upscaleThumb = done.result.thumbnails.find(
      ({ stepId }) => stepId === ai.id,
    )
    expect(canvasThumb?.key).toMatch(/^[0-9a-f]{64}$/)
    expect(inputsThumb?.key).toMatch(/^[0-9a-f]{64}$/)
    expect(sharpenThumb?.key).toMatch(/^[0-9a-f]{64}$/)
    expect(upscaleThumb?.key).toBe(sharpenThumb?.key)
    expect(t.aiEngine.batches).toHaveLength(0)
    expect(
      (
        await t.app.renders.fetchWorkflow(
          t.ann,
          workflow.id,
          RenderKind.WorkflowNode,
          sharpenThumb?.key ?? '',
        )
      ).mediaType,
    ).toBe('image/webp')
  })
})

describe('a workflow with nothing but its input layer', () => {
  async function workflowWithoutSlot() {
    const source = await t.uploadImage(t.ann)
    const { pipeline, output } = createWorkflow('Only input')
    return t.app.workflows.create(t.ann, 'Only input', {
      pipeline,
      canvasSize: CanvasSize.MatchInput,
      inputs: [source.id],
      output,
    })
  }

  it('renders its pictures, the input image drawn in its input layer', async () => {
    const workflow = await workflowWithoutSlot()

    const preview = await run(
      await t.app.renders.requestWorkflowPreview(t.ann, workflow.id, {
        nodeId: INPUTS_NODE_ID,
      }),
    )
    const thumbnails = await run(
      await t.app.renders.requestWorkflowThumbnails(t.ann, workflow.id),
    )

    expect([preview.state, preview.error]).toEqual([JobState.Done, null])
    expect([thumbnails.state, thumbnails.error]).toEqual([JobState.Done, null])
  })
})

describe('workflow previews', () => {
  async function previewWorkflow() {
    const source = await t.uploadImage(t.ann)
    const { pipeline, output } = createWorkflow('Large')
    const layer = pipeline.steps[0]
    if (layer === undefined) throw new Error('missing layer')
    const sharpen = createSharpStep('sharpen')
    const ai = createAiStep({ tool: AiToolId.Upscale, settings: SETTINGS })
    const workflow = await t.app.workflows.create(t.ann, 'Large', {
      pipeline: createPipeline(canvasOfSize(40, 30), [layer, sharpen, ai]),
      canvasSize: CanvasSize.Fixed,
      inputs: [source.id],
      output,
    })
    return { workflow, sharpen, ai }
  }

  it('renders a display-sized picture of one node, with its size, and does not run AI', async () => {
    const { workflow, sharpen, ai } = await previewWorkflow()
    const queued = await t.app.renders.requestWorkflowPreview(
      t.ann,
      workflow.id,
      { nodeId: sharpen.id },
    )
    expect(queued.kind).toBe(JobKind.WorkflowPreview)
    const done = await run(queued)
    if (done.result?.kind !== JobKind.WorkflowPreview) {
      throw new Error('wrong result')
    }
    expect(done.result.nodeId).toBe(sharpen.id)
    expect(done.result.picture).toEqual({
      key: expect.stringMatching(/^[0-9a-f]{64}$/),
      ...FAKE_PICTURE_SIZE,
    })
    expect(t.imageEngine.requests.at(-1)?.target.kind).toBe(
      EngineTargetKind.Preview,
    )
    expect(
      (
        await t.app.renders.fetchWorkflow(
          t.ann,
          workflow.id,
          RenderKind.Preview,
          done.result.picture?.key ?? '',
        )
      ).mediaType,
    ).toBe('image/webp')

    const afterAi = await run(
      await t.app.renders.requestWorkflowPreview(t.ann, workflow.id, {
        nodeId: ai.id,
      }),
    )
    if (afterAi.result?.kind !== JobKind.WorkflowPreview) {
      throw new Error('wrong result')
    }
    expect(afterAi.result.picture?.key).toBe(done.result.picture?.key)
    expect(t.aiEngine.batches).toHaveLength(0)
  })

  it('refuses a node the workflow does not have', async () => {
    const { workflow } = await previewWorkflow()
    await expect(
      t.app.renders.requestWorkflowPreview(t.ann, workflow.id, {
        nodeId: 'no-such-node',
      }),
    ).rejects.toBeInstanceOf(ValidationError)
  })

  it('keeps one request per node and drops an older one for another node (latest wins)', async () => {
    const { workflow, sharpen } = await previewWorkflow()
    const first = await t.app.renders.requestWorkflowPreview(
      t.ann,
      workflow.id,
      { nodeId: sharpen.id },
    )
    const again = await t.app.renders.requestWorkflowPreview(
      t.ann,
      workflow.id,
      { nodeId: sharpen.id },
    )
    expect(again.id).toBe(first.id)
    const other = await t.app.renders.requestWorkflowPreview(
      t.ann,
      workflow.id,
      { nodeId: CANVAS_NODE_ID },
    )
    expect(other.id).not.toBe(first.id)
    expect((await t.app.jobs.get(t.ann, first.id)).state).toBe(
      JobState.Cancelled,
    )
    expect((await run(other)).state).toBe(JobState.Done)
  })

  it("does not show one person another person's workflow", async () => {
    const { workflow, sharpen } = await previewWorkflow()
    await expect(
      t.app.renders.requestWorkflowPreview(t.bob, workflow.id, {
        nodeId: sharpen.id,
      }),
    ).rejects.toBeInstanceOf(NotFoundError)
  })
})

describe('the full-size workflow pictures the browser engines draw on (decision 37)', () => {
  async function tiledWorkflow() {
    const source = await t.uploadImage(t.ann)
    const { pipeline, output } = createWorkflow('Tiled')
    const layer = pipeline.steps[0]
    if (layer === undefined) throw new Error('missing layer')
    const median = createSharpStep('median', { size: 3 })
    const flip = createSharpStep('flip')
    const workflow = await t.app.workflows.create(t.ann, 'Tiled', {
      pipeline: createPipeline(canvasOfSize(40, 30), [layer, median, flip]),
      canvasSize: CanvasSize.Fixed,
      inputs: [source.id],
      output,
    })
    return { workflow, median, flip, source }
  }

  it('is made as tiles through the step asked for, with the input image drawn in', async () => {
    const { workflow, median, source } = await tiledWorkflow()

    const job = await t.app.renders.requestWorkflowPictureTiles(
      t.ann,
      workflow.id,
      { throughStepId: median.id, sourceId: source.id },
    )
    expect(job.kind).toBe(JobKind.WorkflowPreview)
    const done = await run(job)

    if (done.result?.kind !== JobKind.WorkflowPreview) {
      throw new Error('wrong result')
    }
    const picture = done.result.picture
    if (picture === null) throw new Error('no picture')
    expect(picture).toMatchObject(FAKE_PICTURE_SIZE)
    const request = t.imageEngine.requests.at(-1)
    expect(request?.target.kind).toBe(EngineTargetKind.Tiles)
    expect(
      request?.steps.map((step) =>
        step.kind === 'sharp' ? step.op : step.kind,
      ),
    ).toEqual(['layer', 'median'])
    expect(request?.steps[0]).toMatchObject({
      path: await t.app.sources.pathOf(t.ann, source.id),
    })
    expect(
      await t.app.renders.workflowPictureInfo(t.ann, workflow.id, picture.key),
    ).toEqual({ ...FAKE_PICTURE_SIZE, tileSize: 512 })
    const tile = await t.app.renders.workflowPictureTile(
      t.ann,
      workflow.id,
      picture.key,
      '0_0_0',
    )
    expect(tile.mediaType).toBe('image/webp')
  })

  it('neither replaces the node picture shown beside the diagram nor is replaced by it', async () => {
    const { workflow, median, flip } = await tiledWorkflow()
    const preview = await t.app.renders.requestWorkflowPreview(
      t.ann,
      workflow.id,
      { nodeId: flip.id },
    )
    const tiles = await t.app.renders.requestWorkflowPictureTiles(
      t.ann,
      workflow.id,
      { throughStepId: median.id },
    )

    expect(
      (
        await t.app.renders.requestWorkflowPictureTiles(t.ann, workflow.id, {
          throughStepId: median.id,
        })
      ).id,
    ).toBe(tiles.id)
    expect(
      (
        await t.app.renders.requestWorkflowPreview(t.ann, workflow.id, {
          nodeId: flip.id,
        })
      ).id,
    ).toBe(preview.id)
    expect((await run(preview)).state).toBe(JobState.Done)
    expect((await finished(tiles)).state).toBe(JobState.Done)
  })

  it('refuses a step the workflow does not have', async () => {
    const { workflow } = await tiledWorkflow()
    await expect(
      t.app.renders.requestWorkflowPictureTiles(t.ann, workflow.id, {
        throughStepId: 'missing',
      }),
    ).rejects.toBeInstanceOf(ValidationError)
  })

  it('keeps the picture through each step asked for as tiles with the small pictures, drawing only the nodes asked for', async () => {
    const { workflow, median } = await tiledWorkflow()

    const done = await run(
      await t.app.renders.requestWorkflowThumbnails(t.ann, workflow.id, {
        nodeIds: [median.id],
        tileNodeIds: [median.id],
      }),
    )

    if (done.result?.kind !== JobKind.WorkflowThumbnail) {
      throw new Error('wrong result')
    }
    expect(done.result.thumbnails.map(({ stepId }) => stepId)).toEqual([
      median.id,
    ])
    expect(done.result.tiles).toEqual([
      {
        stepId: median.id,
        key: expect.stringMatching(/^[0-9a-f]{64}$/),
        size: FAKE_PICTURE_SIZE,
      },
    ])
    const [tiles] = done.result.tiles
    expect(
      await t.app.renders.workflowPictureInfo(
        t.ann,
        workflow.id,
        tiles?.key ?? '',
      ),
    ).toEqual({ ...FAKE_PICTURE_SIZE, tileSize: 512 })
  })

  it('leaves another ask of the same revision to finish, and gives the same ask the job already queued', async () => {
    const { workflow, median } = await tiledWorkflow()
    const all = await t.app.renders.requestWorkflowThumbnails(
      t.ann,
      workflow.id,
    )
    const fewer = await t.app.renders.requestWorkflowThumbnails(
      t.ann,
      workflow.id,
      { nodeIds: [median.id], tileNodeIds: [median.id] },
    )
    const allAgain = await t.app.renders.requestWorkflowThumbnails(
      t.ann,
      workflow.id,
    )

    expect(fewer.id).not.toBe(all.id)
    expect(allAgain.id).toBe(all.id)
    expect((await t.app.jobs.get(t.ann, all.id)).state).not.toBe(
      JobState.Cancelled,
    )
  })

  it('refuses a node to keep as tiles that the workflow does not have', async () => {
    const { workflow } = await tiledWorkflow()
    await expect(
      t.app.renders.requestWorkflowThumbnails(t.ann, workflow.id, {
        tileNodeIds: ['missing'],
      }),
    ).rejects.toBeInstanceOf(ValidationError)
  })

  it("does not find a picture never made or a key that is not a hash, and treats another User's workflow as missing", async () => {
    const { workflow, median } = await tiledWorkflow()
    const first = '0_0_0'
    for (const key of ['b'.repeat(64), '../etc/passwd']) {
      await expect(
        t.app.renders.workflowPictureInfo(t.ann, workflow.id, key),
      ).rejects.toBeInstanceOf(NotFoundError)
      await expect(
        t.app.renders.workflowPictureTile(t.ann, workflow.id, key, first),
      ).rejects.toBeInstanceOf(NotFoundError)
    }
    const requests = [
      t.app.renders.requestWorkflowPictureTiles(t.bob, workflow.id, {
        throughStepId: median.id,
      }),
      t.app.renders.workflowPictureInfo(t.bob, workflow.id, 'a'.repeat(64)),
      t.app.renders.workflowPictureTile(
        t.bob,
        workflow.id,
        'a'.repeat(64),
        first,
      ),
    ]
    await Promise.all(
      requests.map((request) =>
        expect(request).rejects.toBeInstanceOf(NotFoundError),
      ),
    )
  })
})

describe('exportFormats', () => {
  it('lists the formats this machine can write, starting with the original', async () => {
    const formats = await t.app.renders.exportFormats()
    expect(formats[0]).toBe(ExportFormat.Original)
    expect(formats).toContain(ExportFormat.Png)
    expect(formats).toContain(ExportFormat.Jpeg)
    expect(new Set(formats).size).toBe(formats.length)
  })
})
