import { describe, expect, it } from 'vitest'

import { AiToolId } from '@/features/ai/ai-tools'
import { ThumbnailFrom } from '@/features/documents/document-render'
import { serverAskOf } from '@/features/documents/engine-thumbnails'
import { canvasOfSize } from '@/features/pipeline/canvas'
import {
  createAiStep,
  createGroupStep,
  createSharpStep,
} from '@/features/pipeline/pipeline'
import { BrowserStartKind } from '@/features/pipeline/plan/browser-plan'
import { NO_BROWSER_VERSIONS } from '@/features/pipeline/plan/browser-versions'
import type { BrowserVersions } from '@/features/pipeline/plan/browser-versions'
import { planKey, planPipeline } from '@/features/pipeline/plan/plan-pipeline'
import type { PlanLookups } from '@/features/pipeline/plan/plan-pipeline'
import type { BrowserVersion } from '@/features/render-engine/browser-version'
import { inputLayerOf } from '@/features/workflows/segments'
import { CanvasSize, createWorkflow } from '@/features/workflows/workflow'
import type { WorkflowDefinition } from '@/features/workflows/workflow'
import {
  everyNodeFromServer,
  filledForBrowser,
  planWorkflowNode,
  planWorkflowNodes,
} from '@/features/workflows/workflow-engine-pictures'
import {
  CANVAS_NODE_ID,
  INPUTS_NODE_ID,
  OUTPUT_NODE_ID,
} from '@/features/workflows/workflow-graph-layout'
import {
  filledWorkflow,
  shownForWorkflowNode,
} from '@/features/workflows/workflow-thumb-plan'

const IMAGE = {
  contentHash: 'c'.repeat(64),
  path: '/api/v1/preview-copies/images/image',
  width: 30,
  height: 20,
}

const DRAWN: BrowserVersion = { draw: (_step, input) => input }

/** The browser draws flip and both kinds of pixel layer; anything else is the server's. */
const VERSIONS: BrowserVersions = {
  ...NO_BROWSER_VERSIONS,
  sharp: { flip: DRAWN },
  layers: { 'pixel-layer': DRAWN, 'input-layer': DRAWN },
}

const LOOKUPS: PlanLookups = {
  aiResultPath: async () => undefined,
  source: async (id) => (id === 'image' ? IMAGE : undefined),
  used: async () => undefined,
  painting: async () => undefined,
  lut: async () => undefined,
  depth: async () => undefined,
}

const UPSCALE = {
  tool: AiToolId.Upscale,
  settings: { model: 'm', scale: 4, iterations: 1, tta: false },
} as const

function definition(
  steps: WorkflowDefinition['pipeline']['steps'] = [],
  inputs: string[] = ['image'],
): WorkflowDefinition {
  const { pipeline, output, canvasSize } = createWorkflow('Pictures')
  return {
    pipeline: { ...pipeline, steps: [...pipeline.steps, ...steps] },
    inputs,
    output,
    canvasSize,
  }
}

describe('a workflow as its diagram pictures show it, in the browser and on the server alike', () => {
  it('draws the input image the filmstrip shows, else the last added, on the canvas a run gives it', async () => {
    const workflow = definition([], ['other', 'image'])

    const filled = await filledForBrowser(workflow, undefined, LOOKUPS)

    expect(filled).toEqual(
      filledWorkflow(workflow, { id: 'image', width: 30, height: 20 }),
    )
    expect(workflow.canvasSize).toBe(CanvasSize.MatchInput)
    expect(filled.pipeline.canvas).toMatchObject({ width: 30, height: 20 })
  })

  it('leaves the input layer drawing nothing when the image cannot be found, or there is none', async () => {
    const workflow = definition([], ['gone'])

    expect(await filledForBrowser(workflow, undefined, LOOKUPS)).toEqual(
      filledWorkflow(workflow, undefined),
    )
    expect(filledWorkflow(workflow, undefined)).toEqual({
      pipeline: workflow.pipeline,
      inputLayerId: inputLayerOf(workflow.pipeline).id,
    })
  })
})

describe('which diagram pictures the browser engine draws (decision 37 of the browser preview to-do)', () => {
  it('draws every node it has a version of, the canvas from the blank canvas', async () => {
    const flip = createSharpStep('flip')
    const filled = await filledForBrowser(
      definition([flip]),
      undefined,
      LOOKUPS,
    )

    const planned = await planWorkflowNodes(
      filled,
      [CANVAS_NODE_ID, INPUTS_NODE_ID, flip.id, OUTPUT_NODE_ID],
      LOOKUPS,
      VERSIONS,
    )

    expect(planned.map(({ stepId, from }) => ({ stepId, from }))).toEqual([
      { stepId: CANVAS_NODE_ID, from: ThumbnailFrom.Engine },
      { stepId: INPUTS_NODE_ID, from: ThumbnailFrom.Engine },
      { stepId: flip.id, from: ThumbnailFrom.Engine },
      { stepId: OUTPUT_NODE_ID, from: ThumbnailFrom.Engine },
    ])
    const [canvas] = planned
    if (canvas?.from !== ThumbnailFrom.Engine) throw new Error('not drawn')
    expect(canvas.plan.start).toEqual({
      kind: BrowserStartKind.Canvas,
      canvas: filled.pipeline.canvas,
    })
    expect(serverAskOf(planned)).toEqual({
      stepIds: [],
      beforeStepIds: [],
      tileStepIds: [],
    })
  })

  it("leaves AI steps out, as the server's workflow pictures do", async () => {
    const ai = createAiStep(UPSCALE)
    const flip = createSharpStep('flip')
    const filled = await filledForBrowser(
      definition([ai, flip]),
      undefined,
      LOOKUPS,
    )

    const plan = await planWorkflowNode(filled, flip.id, LOOKUPS, VERSIONS)

    expect(plan?.steps.map(({ stepId }) => stepId)).toEqual([
      filled.inputLayerId,
      flip.id,
    ])
    expect(plan?.standIns).toEqual([])
  })

  it('leaves a step with no browser version to the server, and draws the nodes after it on its picture through that step', async () => {
    const negate = createSharpStep('negate')
    const flip = createSharpStep('flip')
    const filled = await filledForBrowser(
      definition([negate, flip]),
      undefined,
      LOOKUPS,
    )

    const planned = await planWorkflowNodes(
      filled,
      [negate.id, flip.id, OUTPUT_NODE_ID],
      LOOKUPS,
      VERSIONS,
    )

    expect(planned.map(({ from }) => from)).toEqual([
      ThumbnailFrom.Server,
      ThumbnailFrom.Engine,
      ThumbnailFrom.Engine,
    ])
    const after = planned[1]
    if (after?.from !== ThumbnailFrom.Engine) throw new Error('not drawn')
    const shown = shownForWorkflowNode(
      filled.pipeline,
      negate.id,
      filled.inputLayerId,
    )
    if (shown === undefined) throw new Error('no picture through negate')
    expect(after.plan.start).toEqual({
      kind: BrowserStartKind.Server,
      throughStepId: negate.id,
      key: await planKey(
        await planPipeline(shown.canvas, shown.steps, LOOKUPS),
      ),
    })
    expect(serverAskOf(planned)).toEqual({
      stepIds: [negate.id],
      beforeStepIds: [],
      tileStepIds: [negate.id],
    })
  })

  it('gives no picture to a node whose steps make none, such as a group', async () => {
    const group = createGroupStep([createSharpStep('flip')])
    const filled = await filledForBrowser(
      definition([group]),
      undefined,
      LOOKUPS,
    )

    expect(
      await planWorkflowNodes(filled, [group.id], LOOKUPS, VERSIONS),
    ).toEqual([{ stepId: group.id, from: ThumbnailFrom.None }])
    expect(
      await planWorkflowNode(filled, group.id, LOOKUPS, VERSIONS),
    ).toBeUndefined()
  })

  it('leaves every picture to the server when the browser cannot plan them', () => {
    expect(everyNodeFromServer(['canvas', 'output'])).toEqual({
      ask: {
        stepIds: ['canvas', 'output'],
        beforeStepIds: [],
        tileStepIds: [],
      },
      thumbnails: [
        { stepId: 'canvas', from: ThumbnailFrom.Server },
        { stepId: 'output', from: ThumbnailFrom.Server },
      ],
    })
  })
})

describe('the canvas a workflow picture is drawn on', () => {
  it("is the workflow's own when its size is fixed", async () => {
    const fixed: WorkflowDefinition = {
      ...definition(),
      canvasSize: CanvasSize.Fixed,
    }
    const filled = await filledForBrowser(fixed, 'image', LOOKUPS)
    expect(filled.pipeline.canvas).toEqual(fixed.pipeline.canvas)
    expect(filled.pipeline.canvas).not.toEqual(canvasOfSize(30, 20))
  })
})
