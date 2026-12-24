import { act, renderHook, waitFor } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import { createQueryClient } from '@/features/app/query-client'
import { ThumbnailFrom } from '@/features/documents/document-render'
import { workflowPictureUrl } from '@/features/documents/image-urls'
import { getDrawingPart } from '@/features/documents/documents-client'
import { loadPictureInfo, loadTile } from '@/features/documents/load-picture'
import { planLookups } from '@/features/documents/plan-lookups'
import { enginePictures } from '@/features/documents/picture-loader'
import { canvasOfSize } from '@/features/pipeline/canvas'
import { EMPTY_EDIT_HISTORY } from '@/features/pipeline/edit-history'
import { createPipeline, createSharpStep } from '@/features/pipeline/pipeline'
import type { PipelineStep } from '@/features/pipeline/pipeline'
import { BrowserStartKind } from '@/features/pipeline/plan/browser-plan'
import type { PlanInputs } from '@/features/pipeline/plan/plan-inputs'
import type { ImageSupply } from '@/features/render-engine/render-engine-client'
import { RenderNodeKind } from '@/features/render-engine/render-graph'
import type { RenderRequest } from '@/features/render-engine/render-graph'
import { PixelSourceKind } from '@/features/render-engine/renderer'
import { FakeFrame } from '@/features/render-engine/testing/fake-renderer'
import { renderEngine } from '@/features/render-engine/use-render-engine'
import { useWorkflowEngineThumbnails } from '@/features/workflows/use-workflow-engine-thumbnails'
import { CanvasSize, createWorkflow } from '@/features/workflows/workflow'
import {
  filledForBrowser,
  planWorkflowNode,
} from '@/features/workflows/workflow-engine-pictures'
import { OUTPUT_NODE_ID } from '@/features/workflows/workflow-graph-layout'
import { useBrowserPictureStore } from '@/store/browser-picture-store'
import { usePipelineStore } from '@/store/pipeline-store'
import { resetStores } from '@/store/reset-stores'
import { queryWrapper } from '@/test/query-wrapper'
import { giveThumbnails } from '@/test/server-picture-fixtures'

vi.mock('@/features/documents/documents-client', () => ({
  getDrawing: vi.fn(),
  getDrawingPart: vi.fn(),
}))
vi.mock('@/features/documents/load-picture', () => ({
  loadPictureInfo: vi.fn(),
  loadTile: vi.fn(),
}))

const WORKFLOW_ID = 'wf-1'
const SOURCE = 'source-1'

const engine = {
  start: vi.fn(),
  stop: vi.fn(),
  render: vi.fn(),
  readPixels: vi.fn(),
  show: vi.fn(),
  hide: vi.fn(),
}

function imageAnswer(): PlanInputs {
  return {
    images: {
      [SOURCE]: { contentHash: 'a'.repeat(64), width: 40, height: 30 },
    },
    documents: {},
    workflows: {},
    paintings: {},
    aiResults: {},
    depths: {},
    luts: {},
  }
}

function openWorkflow(steps: ReadonlyArray<PipelineStep>) {
  const workflow = createWorkflow('Tiled')
  const [layer] = workflow.pipeline.steps
  if (layer === undefined) throw new Error('missing input layer')
  const definition = {
    ...workflow,
    pipeline: createPipeline(canvasOfSize(40, 30), [layer, ...steps]),
    canvasSize: CanvasSize.Fixed,
    inputs: [SOURCE],
  }
  usePipelineStore.getState().confirmWorkflow(
    {
      ...definition,
      id: WORKFLOW_ID,
      revision: 3,
      detailsRevision: 0,
      used: [],
      canUndo: false,
      canRedo: false,
      history: EMPTY_EDIT_HISTORY,
      createdAt: '2026-01-01T00:00:00.000Z',
      updatedAt: '2026-01-01T00:00:00.000Z',
    },
    true,
  )
  return definition
}

async function drawTargets(
  request: RenderRequest,
  supply?: ImageSupply,
): Promise<ReadonlyMap<string, ImageBitmap>> {
  const images: string[] = []
  for (const node of request.nodes) {
    if (node.kind === RenderNodeKind.Image && node.source === undefined)
      images.push(node.key)
  }
  const supplied = images.length > 0 ? await supply?.(images) : undefined
  for (const source of supplied?.values() ?? []) {
    if (source.kind === PixelSourceKind.Bitmap) source.bitmap.close()
  }
  return new Map(request.targets.map((key) => [key, new FakeFrame(1, 1)]))
}

let made = 0
const toUrl = vi.fn(async (): Promise<string> => {
  made += 1
  return `blob:${made}`
})

function thumbnails() {
  return useBrowserPictureStore.getState().engineThumbnails[WORKFLOW_ID]
}

function thumbnailOf(stepId: string) {
  return thumbnails()?.thumbnails.find((each) => each.stepId === stepId)
}

let client = createQueryClient()

beforeEach(() => {
  client = createQueryClient()
  made = 0
  enginePictures.clear()
  resetStores()
  vi.spyOn(renderEngine, 'client').mockReturnValue(engine)
  engine.render.mockImplementation(drawTargets)
  vi.mocked(getDrawingPart).mockResolvedValue(imageAnswer())
  vi.mocked(loadPictureInfo).mockResolvedValue({ width: 40, height: 30 })
  vi.mocked(loadTile).mockImplementation(async () => new FakeFrame(1, 1))
})

afterEach(() => {
  vi.restoreAllMocks()
  vi.resetAllMocks()
})

describe('the small pictures of a workflow diagram the engine draws (decision 37 of the browser preview to-do)', () => {
  it('draws every node with the input image drawn in, each as an object URL, leaving nothing to the server', async () => {
    const flip = createSharpStep('flip')
    openWorkflow([flip])

    renderHook(
      () => useWorkflowEngineThumbnails(WORKFLOW_ID, true, toUrl),
      queryWrapper(client),
    )

    await waitFor(() => expect(thumbnailOf(flip.id)?.picture).toBeDefined())
    expect(thumbnailOf(flip.id)).toMatchObject({
      from: ThumbnailFrom.Engine,
      picture: { url: expect.stringMatching(/^blob:/) },
    })
    expect(thumbnailOf(OUTPUT_NODE_ID)?.picture?.url).toMatch(/^blob:/)
    expect(thumbnails()?.ask).toEqual({
      stepIds: [],
      beforeStepIds: [],
      tileStepIds: [],
    })
    expect(
      useBrowserPictureStore.getState().thumbnailDocuments[WORKFLOW_ID],
    ).toBe(true)
  })

  it('leaves a step with no browser version to the server, and draws the nodes after it on its picture as tiles when the server keeps it', async () => {
    const median = createSharpStep('median', { size: 3 })
    const flip = createSharpStep('flip')
    const definition = openWorkflow([median, flip])

    renderHook(
      () => useWorkflowEngineThumbnails(WORKFLOW_ID, true, toUrl),
      queryWrapper(client),
    )

    await waitFor(() =>
      expect(thumbnails()?.ask).toEqual({
        stepIds: [median.id],
        beforeStepIds: [],
        tileStepIds: [median.id],
      }),
    )
    expect(thumbnailOf(median.id)?.from).toBe(ThumbnailFrom.Server)
    expect(thumbnailOf(flip.id)?.picture).toBeUndefined()

    const lookups = planLookups(client, WORKFLOW_ID)
    const filled = await filledForBrowser(definition, undefined, lookups)
    const plan = await planWorkflowNode(filled, flip.id, lookups)
    if (plan?.start.kind !== BrowserStartKind.Server) {
      throw new Error('not drawn on the server picture')
    }
    const tiles = [
      {
        stepId: median.id,
        key: plan.start.key,
        size: { width: 40, height: 30 },
      },
    ]
    act(() => giveThumbnails(client, WORKFLOW_ID, [], tiles))

    await waitFor(() => expect(thumbnailOf(flip.id)?.picture).toBeDefined())
    expect(
      vi.mocked(loadTile).mock.calls.map(([picture]) => picture),
    ).toContain(workflowPictureUrl(WORKFLOW_ID, plan.start.key))
  })

  it('draws nothing while the server draws the pictures, and frees what it drew when the page closes', async () => {
    const flip = createSharpStep('flip')
    openWorkflow([flip])
    const { unmount } = renderHook(
      () => useWorkflowEngineThumbnails(WORKFLOW_ID, false, toUrl),
      queryWrapper(client),
    )

    await new Promise((resolve) => setTimeout(resolve, 400))
    expect(engine.render).not.toHaveBeenCalled()
    unmount()
    expect(
      useBrowserPictureStore.getState().thumbnailDocuments[WORKFLOW_ID],
    ).toBeUndefined()
  })
})
