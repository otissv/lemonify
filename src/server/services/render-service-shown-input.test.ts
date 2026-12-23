import { afterEach, beforeEach, describe, expect, it } from 'vitest'

import { createPipeline, createSharpStep } from '@/features/pipeline/pipeline'
import { CanvasSize, createWorkflow } from '@/features/workflows/workflow'
import {
  CANVAS_NODE_ID,
  INPUTS_NODE_ID,
} from '@/features/workflows/workflow-graph-layout'
import { canvasOfSize } from '@/features/pipeline/canvas'

import { ValidationError } from '../errors.ts'
import { JobKind, JobState, isTerminal } from '../jobs/job-types.ts'
import { createTestApp } from '../testing/test-app.ts'
import type { TestApp } from '../testing/test-app.ts'
import type { JobView } from '@/features/jobs/job-view'

let t: TestApp

beforeEach(async () => {
  t = await createTestApp()
})

afterEach(async () => {
  await t.close()
})

async function run(job: JobView): Promise<JobView> {
  await t.app.scheduler.start()
  const limit = Date.now() + 3000
  while (Date.now() < limit) {
    const current = await t.app.jobs.get(t.ann, job.id)
    if (isTerminal(current.state)) return current
    await new Promise((resolve) => setTimeout(resolve, 5))
  }
  throw new Error('The job did not finish in time.')
}

/** A workflow on a red and a blue input image, the blue one added last. */
async function twoImageWorkflow() {
  const red = await t.uploadImage(t.ann, '#ff0000', 'red.png')
  const blue = await t.uploadImage(t.ann, '#0000ff', 'blue.png')
  const { pipeline, output } = createWorkflow('Two')
  const flip = createSharpStep('flip')
  const workflow = await t.app.workflows.create(t.ann, 'Two', {
    pipeline: createPipeline(canvasOfSize(40, 30), [...pipeline.steps, flip]),
    canvasSize: CanvasSize.Fixed,
    inputs: [red.id, blue.id],
    output,
  })
  return { red, blue, flip, workflow }
}

async function previewKey(
  workflowId: string,
  nodeId: string,
  sourceId?: string,
): Promise<string | undefined> {
  const done = await run(
    await t.app.renders.requestWorkflowPreview(t.ann, workflowId, {
      nodeId,
      sourceId,
    }),
  )
  if (done.result?.kind !== JobKind.WorkflowPreview) {
    throw new Error('wrong result')
  }
  return done.result.picture?.key
}

describe('the input image a workflow’s pictures show', () => {
  it('is the one chosen, each with a picture of its own, or the last added when none is chosen', async () => {
    const { red, blue, flip, workflow } = await twoImageWorkflow()

    const shownRed = await previewKey(workflow.id, flip.id, red.id)
    const shownBlue = await previewKey(workflow.id, flip.id, blue.id)
    const shownLast = await previewKey(workflow.id, flip.id)

    expect(shownRed).toBeDefined()
    expect(shownRed).not.toBe(shownBlue)
    expect(shownLast).toBe(shownBlue)
  })

  it('is drawn in every thumbnail when chosen', async () => {
    const { red, blue, flip, workflow } = await twoImageWorkflow()

    async function flipThumbnail(sourceId: string): Promise<string | null> {
      const done = await run(
        await t.app.renders.requestWorkflowThumbnails(t.ann, workflow.id, {
          sourceId,
        }),
      )
      if (done.result?.kind !== JobKind.WorkflowThumbnail) {
        throw new Error('wrong result')
      }
      return (
        done.result.thumbnails.find(({ stepId }) => stepId === flip.id)?.key ??
        null
      )
    }

    const redKey = await flipThumbnail(red.id)
    const blueKey = await flipThumbnail(blue.id)

    expect(redKey).not.toBeNull()
    expect(redKey).not.toBe(blueKey)
  })

  it('replaces an older request for another image (latest wins), and keeps one for the same image', async () => {
    const { red, blue, workflow } = await twoImageWorkflow()

    const first = await t.app.renders.requestWorkflowPreview(
      t.ann,
      workflow.id,
      { nodeId: CANVAS_NODE_ID, sourceId: red.id },
    )
    const again = await t.app.renders.requestWorkflowPreview(
      t.ann,
      workflow.id,
      { nodeId: CANVAS_NODE_ID, sourceId: red.id },
    )
    const other = await t.app.renders.requestWorkflowPreview(
      t.ann,
      workflow.id,
      { nodeId: CANVAS_NODE_ID, sourceId: blue.id },
    )

    expect(again.id).toBe(first.id)
    expect(other.id).not.toBe(first.id)
    expect((await t.app.jobs.get(t.ann, first.id)).state).toBe(
      JobState.Cancelled,
    )
  })

  it('must be one of the workflow’s input images', async () => {
    const { workflow } = await twoImageWorkflow()
    const other = await t.uploadImage(t.ann, '#00ff00', 'green.png')

    await expect(
      t.app.renders.requestWorkflowPreview(t.ann, workflow.id, {
        nodeId: INPUTS_NODE_ID,
        sourceId: other.id,
      }),
    ).rejects.toThrow(ValidationError)
    await expect(
      t.app.renders.requestWorkflowThumbnails(t.ann, workflow.id, {
        sourceId: other.id,
      }),
    ).rejects.toThrow("That image is not one of the workflow's input images.")
  })
})
