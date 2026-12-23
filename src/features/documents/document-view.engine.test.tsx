import { act, fireEvent, screen, waitFor } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import {
  getDocument,
  listDocuments,
  getDrawing,
  getDrawingPart,
} from '@/features/documents/documents-client'
import { loadPictureInfo, loadTile } from '@/features/documents/load-picture'
import { PictureSourceKind } from '@/features/documents/picture-source'
import { samplePicture } from '@/features/colour/sample-colour'
import { useColourPickStore } from '@/features/colour/colour-pick'
import { waitForJob } from '@/features/jobs/follow-job'
import { AiToolId } from '@/features/ai/ai-tools'
import { StepViewPart } from '@/features/overlay/step-view'
import { createAiStep, createSharpStep } from '@/features/pipeline/pipeline'
import { BrowserStartKind } from '@/features/pipeline/plan/browser-plan'
import { emptyPlanInputs } from '@/features/pipeline/plan/plan-inputs'
import type { PlanInputs } from '@/features/pipeline/plan/plan-inputs'
import {
  requestPictureTiles,
  requestPreview,
  requestThumbnails,
} from '@/features/render/render-functions'
import { EngineStatus } from '@/features/render-engine/engine-kind'
import type {
  ImageSupply,
  RenderEngineClientOptions,
} from '@/features/render-engine/render-engine-client'
import { RenderNodeKind } from '@/features/render-engine/render-graph'
import type { RenderRequest } from '@/features/render-engine/render-graph'
import { FakeFrame } from '@/features/render-engine/testing/fake-renderer'
import { listWorkflows } from '@/features/workflows/workflows-client'
import { JobKind, JobState } from '@/server/jobs/job-types'
import type { JobView } from '@/features/jobs/job-view'
import { useBrowserPictureStore } from '@/store/browser-picture-store'
import { resetStores } from '@/store/reset-stores'
import { usePipelineStore } from '@/store/pipeline-store'
import { Tool, useUiStore } from '@/store/ui-store'
import {
  DOCUMENT_ID,
  documentView,
  documentPage,
} from '@/test/document-fixtures'
import { pipelineOf } from '@/test/pipelines'
import { renderApp } from '@/test/render-app'
import { workflowPage } from '@/test/workflow-fixtures'

const { engine } = vi.hoisted(() => ({
  engine: {
    render: vi.fn(),
    readPixels: vi.fn(),
  },
}))

vi.mock('@/features/render-engine/render-engine-client', async (original) => ({
  ...(await original<
    typeof import('@/features/render-engine/render-engine-client')
  >()),
  createRenderEngineClient: (options: RenderEngineClientOptions) => ({
    start: () => options.onStatus(EngineStatus.WebGpu),
    stop: () => undefined,
    render: engine.render,
    readPixels: engine.readPixels,
  }),
}))
vi.mock('@/features/documents/documents-client', () => ({
  listDocuments: vi.fn(),
  getDocument: vi.fn(),
  getDrawing: vi.fn(),
  getDrawingPart: vi.fn(),
  createDocument: vi.fn(),
  deleteDocument: vi.fn(),
  changeDocument: vi.fn(),
  undoDocument: vi.fn(),
  redoDocument: vi.fn(),
  updateDocument: vi.fn(),
}))
vi.mock('@/features/workflows/workflows-client', () => ({
  listWorkflows: vi.fn(),
  updateWorkflow: vi.fn(),
  deleteWorkflow: vi.fn(),
  freeWorkflowName: vi.fn(),
}))
vi.mock('@/features/render/render-functions', () => ({
  requestPreview: vi.fn(),
  requestPictureTiles: vi.fn(),
  requestThumbnails: vi.fn(),
  requestAiStep: vi.fn(),
}))
vi.mock('@/features/jobs/follow-job', () => ({ waitForJob: vi.fn() }))
vi.mock('@/features/documents/load-picture', () => ({
  loadPictureInfo: vi.fn(),
  loadTile: vi.fn(),
}))
vi.mock('@/features/colour/sample-colour', async (original) => ({
  ...(await original<typeof import('@/features/colour/sample-colour')>()),
  samplePicture: vi.fn(),
}))

const HASH = 'c'.repeat(64)

/** The browser draws the source's layer, but not the median over it, which the server draws (decision 5). */
const MEDIAN = createSharpStep('median', { size: 3 })
const view = documentView([MEDIAN])
const SOURCE_ID = view.source.id

function inputs(): PlanInputs {
  return {
    ...emptyPlanInputs(),
    images: { [SOURCE_ID]: { contentHash: HASH, width: 10, height: 10 } },
  }
}

/** Draws each target as a fake frame, asking for every image it is sent without pixels and freeing what it is given. */
async function drawTargets(
  request: RenderRequest,
  supply?: ImageSupply,
): Promise<ReadonlyMap<string, ImageBitmap>> {
  const images: string[] = []
  for (const node of request.nodes) {
    if (node.kind === RenderNodeKind.Image) images.push(node.key)
  }
  const supplied = images.length > 0 ? await supply?.(images) : undefined
  for (const source of supplied?.values() ?? []) {
    if ('bitmap' in source) source.bitmap.close()
  }
  return new Map(request.targets.map((key) => [key, new FakeFrame(1, 1)]))
}

/** The engine's picture is a box of tiles the browser drew. */
function isEngineFrame(picture: HTMLElement): boolean {
  return picture.querySelector('[data-slot="picture-tile"]') !== null
}

/** The key the browser planned the server's part of the picture under. */
function plannedServerKey(): string | undefined {
  const start =
    useBrowserPictureStore.getState().browserPlans[DOCUMENT_ID]?.plan?.start
  return start?.kind === BrowserStartKind.Server ? start.key : undefined
}

function previewJob(key: string): JobView {
  return {
    id: 'preview-job',
    kind: JobKind.Preview,
    state: JobState.Done,
    progress: 1,
    ranOnCpu: false,
    result: {
      kind: JobKind.Preview,
      key,
      width: 10,
      height: 10,
      pendingStepIds: [],
      waitingLayerIds: [],
      outOfDateDepthIds: [],
      problems: [],
    },
    error: null,
    documentId: DOCUMENT_ID,
    workflowRunId: null,
    createdAt: '2026-12-01T00:00:00.000Z',
    startedAt: null,
    finishedAt: null,
  }
}

function enginePicture(): HTMLElement {
  return screen.getByRole('img', { name: 'one.png' })
}

beforeEach(() => {
  resetStores()
  vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue(null)
  vi.mocked(listWorkflows).mockResolvedValue(workflowPage())
  vi.mocked(listDocuments).mockResolvedValue(documentPage())
  vi.mocked(getDocument).mockResolvedValue(view)
  vi.mocked(getDrawing).mockResolvedValue(inputs())
  vi.mocked(getDrawingPart).mockResolvedValue(inputs())
  vi.mocked(requestPictureTiles).mockResolvedValue({
    id: 'preview-job',
  } as never)
  vi.mocked(requestThumbnails).mockReturnValue(new Promise(() => undefined))
  vi.mocked(waitForJob).mockImplementation(async () =>
    previewJob(plannedServerKey() ?? 'none'),
  )
  vi.mocked(loadPictureInfo).mockResolvedValue({ width: 10, height: 10 })
  vi.mocked(loadTile).mockImplementation(async () => new FakeFrame(10, 10))
  engine.render.mockImplementation(drawTargets)
})

afterEach(() => {
  vi.restoreAllMocks()
  vi.resetAllMocks()
  vi.unstubAllGlobals()
})

describe('the canvas on the browser engine (sections 4 and 5.1 of the browser preview to-do)', () => {
  it('shows the engine’s picture of a pipeline it can draw, asking the server for no picture', async () => {
    vi.mocked(getDocument).mockResolvedValue({
      ...view,
      source: null,
      sources: [],
      pipeline: pipelineOf(),
    })

    await renderApp(`/documents/${DOCUMENT_ID}`)

    await waitFor(() => expect(isEngineFrame(enginePicture())).toBe(true))
    expect(loadTile).not.toHaveBeenCalled()
    expect(requestPreview).not.toHaveBeenCalled()
    expect(requestPictureTiles).not.toHaveBeenCalled()
    expect(screen.queryByText('Updating…')).not.toBeInTheDocument()
  })

  it('draws the server’s picture through a step the browser cannot draw (decision 5)', async () => {
    await renderApp(`/documents/${DOCUMENT_ID}`)

    await waitFor(() =>
      expect(enginePicture()).toHaveAttribute(
        'data-picture-key',
        `server:${plannedServerKey()}@0_0_0`,
      ),
    )
    expect(requestPreview).not.toHaveBeenCalled()
    expect(requestPictureTiles).toHaveBeenCalledWith({
      data: { documentId: DOCUMENT_ID, throughStepId: MEDIAN.id },
    })
    expect(screen.queryByText('Updating…')).not.toBeInTheDocument()
  })

  it('says it is rendering while the server’s picture is not the one the browser planned', async () => {
    vi.mocked(waitForJob).mockImplementation(async () =>
      previewJob('d'.repeat(64)),
    )

    await renderApp(`/documents/${DOCUMENT_ID}`)

    await waitFor(() =>
      expect(enginePicture()).toHaveAttribute(
        'data-picture-key',
        `server:${'d'.repeat(64)}@0_0_0`,
      ),
    )
    expect(screen.getByText('Updating…')).toBeInTheDocument()
  })

  it('lets the eyedropper pick from the engine’s own pixels', async () => {
    vi.mocked(samplePicture).mockResolvedValue({ r: 1, g: 2, b: 3, alpha: 1 })
    const picked = vi.fn()
    await renderApp(`/documents/${DOCUMENT_ID}`)
    await waitFor(() => expect(isEngineFrame(enginePicture())).toBe(true))
    act(() => {
      useColourPickStore.getState().start('test', picked)
    })

    const surface = screen.getByRole('application', {
      name: 'Pick a colour from the picture',
    })
    vi.spyOn(surface, 'getBoundingClientRect').mockReturnValue(
      DOMRect.fromRect({ x: 0, y: 0, width: 100, height: 100 }),
    )
    await act(async () => {
      fireEvent.pointerDown(surface, {
        clientX: 50,
        clientY: 25,
        button: 0,
        isPrimary: true,
      })
    })

    expect(samplePicture).toHaveBeenCalledWith(
      {
        kind: PictureSourceKind.Frame,
        of: DOCUMENT_ID,
        shown: expect.objectContaining({
          picture: `server:${plannedServerKey()}@0_0_0`,
        }),
      },
      { x: 0.5, y: 0.25 },
    )
    expect(picked).toHaveBeenCalledWith({ r: 1, g: 2, b: 3, alpha: 1 })
  })

  it('shows the engine’s picture in the Navigator too', async () => {
    await renderApp(`/documents/${DOCUMENT_ID}`)
    await waitFor(() => expect(isEngineFrame(enginePicture())).toBe(true))

    act(() => {
      useUiStore.getState().setActiveTool(Tool.Navigator)
    })

    const navigator = await screen.findByRole('application', {
      name: 'Navigator preview',
    })
    await waitFor(() =>
      expect(
        navigator.querySelector('[data-slot="picture-tile"]'),
      ).not.toBeNull(),
    )
  })

  it('draws the picture before a step a tool draws on, asking the server for no preview', async () => {
    const extract = createSharpStep('extract', {
      left: 0,
      top: 0,
      width: 4,
      height: 4,
    })
    vi.mocked(getDocument).mockResolvedValue(documentView([extract]))
    await renderApp(`/documents/${DOCUMENT_ID}`)
    await waitFor(() => expect(isEngineFrame(enginePicture())).toBe(true))

    act(() => {
      useUiStore.getState().selectStep(DOCUMENT_ID, extract.id)
    })

    await waitFor(() =>
      expect(
        useBrowserPictureStore.getState().enginePreviews[DOCUMENT_ID]?.shown
          ?.view,
      ).toEqual({ stepId: extract.id, part: StepViewPart.Tool }),
    )
    expect(requestPreview).not.toHaveBeenCalled()
  })

  it('keeps drawing the steps above an AI step while it runs, with the loading icon, and redraws when one of them changes (decision 6)', async () => {
    const ai = createAiStep({
      tool: AiToolId.Upscale,
      settings: { model: 'm', scale: 2, iterations: 1, tta: false },
    })
    const tint = createSharpStep('tint', { colour: '#ff0000' })
    const running = documentView([ai, tint])
    vi.mocked(getDocument).mockResolvedValue(running)
    vi.mocked(getDrawingPart).mockImplementation(async (data) =>
      data.kind === 'ai-result'
        ? { ...inputs(), aiResults: { [data.key]: false } }
        : inputs(),
    )
    await renderApp(`/documents/${DOCUMENT_ID}`)
    act(() => {
      usePipelineStore.getState().setAiRun(DOCUMENT_ID, {
        jobId: 'ai-job',
        stepId: ai.id,
        state: JobState.Running,
        progress: 0.5,
      })
    })
    await waitFor(() => expect(isEngineFrame(enginePicture())).toBe(true))
    expect(screen.getByText('Generating…')).toBeInTheDocument()
    const drawn = engine.render.mock.calls.length
    const first =
      useBrowserPictureStore.getState().engineFrames[DOCUMENT_ID]?.key

    act(() => {
      usePipelineStore.getState().confirmDocument(
        {
          ...running,
          revision: 1,
          pipeline: pipelineOf(
            ...running.pipeline.steps.map((step) =>
              step.id === tint.id
                ? { ...tint, options: { colour: '#0000ff' } }
                : step,
            ),
          ),
        },
        true,
      )
    })

    await waitFor(() =>
      expect(
        useBrowserPictureStore.getState().engineFrames[DOCUMENT_ID]?.key,
      ).not.toBe(first),
    )
    expect(engine.render.mock.calls.length).toBeGreaterThan(drawn)
    expect(screen.getByText('Generating…')).toBeInTheDocument()
    expect(requestPreview).not.toHaveBeenCalled()
  })

  it('shows the original as uploaded while comparing', async () => {
    vi.stubGlobal(
      'Image',
      class LoadingImage {
        onload: (() => void) | null = null
        set src(_url: string) {
          queueMicrotask(() => this.onload?.())
        }
      },
    )
    await renderApp(`/documents/${DOCUMENT_ID}`)
    await waitFor(() => expect(isEngineFrame(enginePicture())).toBe(true))

    await act(async () => {
      useUiStore.getState().setShowOriginal(DOCUMENT_ID, true)
    })

    await waitFor(() => expect(enginePicture().tagName).toBe('IMG'))
    expect(enginePicture()).toHaveAttribute(
      'src',
      expect.stringContaining(SOURCE_ID),
    )
  })
})
