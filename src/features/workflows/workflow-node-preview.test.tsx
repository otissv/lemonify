import { render, screen, waitFor } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import { PreviewStatus } from '@/features/documents/document-render'
import { loadPictureInfo, loadTile } from '@/features/documents/load-picture'
import { enginePictures } from '@/features/documents/picture-loader'
import { waitForJob } from '@/features/jobs/follow-job'
import {
  requestWorkflowPictureTiles,
  requestWorkflowPreview,
} from '@/features/render/render-functions'
import { canvasOfSize } from '@/features/pipeline/canvas'
import { EMPTY_EDIT_HISTORY } from '@/features/pipeline/edit-history'
import { createPipeline, createSharpStep } from '@/features/pipeline/pipeline'
import type { PipelineStep } from '@/features/pipeline/pipeline'
import type { PlanInputs } from '@/features/pipeline/plan/plan-inputs'
import { EngineStatus } from '@/features/render-engine/engine-kind'
import type { RenderRequest } from '@/features/render-engine/render-graph'
import { FakeFrame } from '@/features/render-engine/testing/fake-renderer'
import { renderEngine } from '@/features/render-engine/use-render-engine'
import { CanvasSize, createWorkflow } from '@/features/workflows/workflow'
import { WorkflowNodePreview } from '@/features/workflows/workflow-node-preview'
import { JobKind, JobState } from '@/server/jobs/job-types'
import type { JobView } from '@/features/jobs/job-view'
import { useBrowserPictureStore } from '@/store/browser-picture-store'
import { usePipelineStore } from '@/store/pipeline-store'
import { resetStores } from '@/store/reset-stores'

vi.mock('@/features/render/render-functions', () => ({
  requestWorkflowPreview: vi.fn(),
  requestWorkflowPictureTiles: vi.fn(),
}))

const { fetchInput } = vi.hoisted(() => ({ fetchInput: vi.fn() }))

vi.mock('@/features/documents/browser-plan-inputs', async () => {
  const { PlanInputCache: Cache, browserLookups } = await import(
    '@/features/pipeline/plan/plan-input-cache'
  )
  const cache = new Cache(fetchInput)
  return {
    planInputCache: cache,
    planLookups: browserLookups(cache),
    loadPlanInputs: vi.fn(),
  }
})
vi.mock('@/features/documents/load-picture', () => ({
  loadPictureInfo: vi.fn(),
  loadTile: vi.fn(),
}))

vi.mock('@/features/jobs/follow-job', () => ({
  waitForJob: vi.fn(),
}))

const KEY = 'a'.repeat(64)
const WORKFLOW_ID = 'wf-1'

function openWorkflow(): void {
  const workflow = createWorkflow('Web sizes')
  usePipelineStore.getState().confirmWorkflow(
    {
      ...workflow,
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
}

function finishedJob(
  result: JobView['result'],
  state: JobState = JobState.Done,
  error: string | null = null,
): JobView {
  return {
    id: 'job-1',
    kind: JobKind.WorkflowPreview,
    state,
    progress: 1,
    ranOnCpu: false,
    result,
    error,
    documentId: null,
    workflowRunId: null,
    createdAt: '2026-01-01T00:00:00.000Z',
    startedAt: null,
    finishedAt: null,
  }
}

function renderPreview(nodeId = 'output'): ReturnType<typeof render> {
  return render(
    <WorkflowNodePreview
      workflowId={WORKFLOW_ID}
      nodeId={nodeId}
      name="Output"
    />,
  )
}

describe('WorkflowNodePreview', () => {
  beforeEach(() => {
    resetStores()
    openWorkflow()
    vi.mocked(requestWorkflowPreview).mockResolvedValue(
      finishedJob(null, JobState.Waiting),
    )
  })

  afterEach(() => {
    vi.resetAllMocks()
  })

  it('asks for the picture of the node and shows it large on a canvas', async () => {
    vi.mocked(waitForJob).mockResolvedValue(
      finishedJob({
        kind: JobKind.WorkflowPreview,
        nodeId: 'output',
        picture: { key: KEY, width: 1920, height: 1080 },
      }),
    )
    renderPreview()

    expect(screen.getByRole('status')).toHaveTextContent('Updating…')
    const picture = await screen.findByRole('img', { name: 'Output' })
    expect(picture).toHaveAttribute(
      'src',
      `/api/workflows/${WORKFLOW_ID}/renders/preview/${KEY}`,
    )
    expect(screen.getByRole('application', { name: 'Canvas' })).toBeVisible()
    const toolbar = screen.getByRole('toolbar', { name: 'Preview view' })
    expect(toolbar).toContainElement(
      screen.getByRole('textbox', { name: 'Zoom' }),
    )
    expect(toolbar).toContainElement(
      screen.getByRole('button', { name: 'Move the picture left' }),
    )
    expect(requestWorkflowPreview).toHaveBeenCalledWith({
      data: {
        workflowId: WORKFLOW_ID,
        nodeId: 'output',
      },
    })
  })

  it('says so when the node has no picture', async () => {
    vi.mocked(waitForJob).mockResolvedValue(
      finishedJob({
        kind: JobKind.WorkflowPreview,
        nodeId: 'output',
        picture: null,
      }),
    )
    renderPreview()

    expect(
      await screen.findByText('This step has no picture yet.'),
    ).toBeVisible()
    expect(screen.queryByRole('img')).not.toBeInTheDocument()
  })

  it('shows why the picture could not be made', async () => {
    vi.mocked(waitForJob).mockResolvedValue(
      finishedJob(null, JobState.Failed, 'The image is gone.'),
    )
    renderPreview()

    expect(await screen.findByRole('alert')).toHaveTextContent(
      'The image is gone.',
    )
  })

  it('asks again when another node is chosen', async () => {
    vi.mocked(waitForJob).mockResolvedValue(
      finishedJob({
        kind: JobKind.WorkflowPreview,
        nodeId: 'output',
        picture: { key: KEY, width: 10, height: 10 },
      }),
    )
    const { rerender } = renderPreview()
    await screen.findByRole('img')
    rerender(
      <WorkflowNodePreview
        workflowId={WORKFLOW_ID}
        nodeId="canvas"
        name="Canvas"
      />,
    )

    await waitFor(() => {
      expect(requestWorkflowPreview).toHaveBeenLastCalledWith({
        data: {
          workflowId: WORKFLOW_ID,
          nodeId: 'canvas',
        },
      })
    })
  })
})

const SOURCE = 'source-1'

const engine = {
  start: vi.fn(),
  stop: vi.fn(),
  render: vi.fn(),
  readPixels: vi.fn(),
  show: vi.fn(),
  hide: vi.fn(),
}

function openWorkflowWith(steps: ReadonlyArray<PipelineStep>): void {
  const workflow = createWorkflow('Web sizes')
  const [layer] = workflow.pipeline.steps
  if (layer === undefined) throw new Error('missing input layer')
  usePipelineStore.getState().confirmWorkflow(
    {
      ...workflow,
      pipeline: createPipeline(canvasOfSize(40, 30), [layer, ...steps]),
      canvasSize: CanvasSize.Fixed,
      inputs: [SOURCE],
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

function enginePreview() {
  return useBrowserPictureStore.getState().enginePreviews[WORKFLOW_ID]
}

describe('WorkflowNodePreview while a browser engine draws (decision 37 of the browser preview to-do)', () => {
  beforeEach(() => {
    resetStores()
    enginePictures.clear()
    vi.spyOn(renderEngine, 'status').mockReturnValue(EngineStatus.WebGpu)
    vi.spyOn(renderEngine, 'client').mockReturnValue(engine)
    engine.render.mockImplementation(
      async (request: RenderRequest) =>
        new Map(request.targets.map((key) => [key, new FakeFrame(4, 3)])),
    )
    fetchInput.mockResolvedValue(imageAnswer())
    vi.mocked(loadPictureInfo).mockResolvedValue({ width: 40, height: 30 })
    vi.mocked(loadTile).mockImplementation(async () => new FakeFrame(4, 3))
    vi.mocked(requestWorkflowPictureTiles).mockResolvedValue(
      finishedJob(null, JobState.Waiting),
    )
    vi.mocked(waitForJob).mockReturnValue(new Promise(() => undefined))
  })

  afterEach(() => {
    vi.restoreAllMocks()
    vi.resetAllMocks()
  })

  it('draws the node with the engine, with the input image drawn in, and asks the server for nothing', async () => {
    const flip = createSharpStep('flip')
    openWorkflowWith([flip])

    const { container } = renderPreview()

    await waitFor(() =>
      expect(enginePreview()).toMatchObject({
        status: PreviewStatus.Ready,
        shown: { size: { width: 40, height: 30 } },
      }),
    )
    await waitFor(() =>
      expect(container.querySelector('[data-picture-key]')).not.toBeNull(),
    )
    expect(requestWorkflowPreview).not.toHaveBeenCalled()
    expect(requestWorkflowPictureTiles).not.toHaveBeenCalled()
  })

  it('asks the server for the picture through a step with no browser version as tiles, and draws the rest on it', async () => {
    const median = createSharpStep('median', { size: 3 })
    const flip = createSharpStep('flip')
    openWorkflowWith([median, flip])

    renderPreview()

    await waitFor(() =>
      expect(requestWorkflowPictureTiles).toHaveBeenCalledWith({
        data: {
          workflowId: WORKFLOW_ID,
          throughStepId: median.id,
          sourceId: SOURCE,
        },
      }),
    )
    expect(enginePreview()?.status).toBe(PreviewStatus.Rendering)
    expect(requestWorkflowPreview).not.toHaveBeenCalled()
    const server = useBrowserPictureStore.getState().serverPictures[WORKFLOW_ID]
    expect(server).toMatchObject({
      status: PreviewStatus.Rendering,
      throughStepId: median.id,
    })
  })

  it('says so when the node has no picture', async () => {
    openWorkflowWith([])
    const group = createSharpStep('flip')

    render(
      <WorkflowNodePreview
        workflowId={WORKFLOW_ID}
        nodeId={group.id}
        name="Missing"
      />,
    )

    expect(
      await screen.findByText('This step has no picture yet.'),
    ).toBeVisible()
    expect(engine.render).not.toHaveBeenCalled()
  })
})
