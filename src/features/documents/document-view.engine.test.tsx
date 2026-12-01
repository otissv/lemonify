import { act, fireEvent, screen, waitFor } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import {
  getDocument,
  listDocuments,
} from '@/features/documents/document-functions'
import { loadPicture } from '@/features/documents/load-picture'
import { PictureSourceKind } from '@/features/documents/picture-source'
import { samplePicture } from '@/features/colour/sample-colour'
import { useColourPickStore } from '@/features/colour/colour-pick'
import { waitForJob } from '@/features/jobs/follow-job'
import { BrowserStartKind } from '@/features/pipeline/plan/browser-plan'
import { emptyPlanInputs } from '@/features/pipeline/plan/plan-inputs'
import type { PlanInputs } from '@/features/pipeline/plan/plan-inputs'
import {
  getPlanInput,
  getPlanInputs,
  requestPreview,
  requestThumbnails,
} from '@/features/render/render-functions'
import { EngineStatus } from '@/features/render-engine/engine-kind'
import type { RenderEngineClientOptions } from '@/features/render-engine/render-engine-client'
import { listWorkflows } from '@/features/workflows/workflow-functions'
import { JobKind, JobState } from '@/server/jobs/job-types'
import type { JobView } from '@/server/services/job-service'
import { useBrowserPictureStore } from '@/store/browser-picture-store'
import { resetStores } from '@/store/reset-stores'
import { useUiStore } from '@/store/ui-store'
import { DOCUMENT_ID, documentView } from '@/test/document-fixtures'
import { pipelineOf } from '@/test/pipelines'
import { renderApp } from '@/test/render-app'

const { engine } = vi.hoisted(() => ({
  engine: {
    render: vi.fn(),
    frame: vi.fn(),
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
    frame: engine.frame,
    readPixels: engine.readPixels,
  }),
}))
vi.mock('@/features/documents/document-functions', () => ({
  listDocuments: vi.fn(),
  getDocument: vi.fn(),
  createDocument: vi.fn(),
  deleteDocument: vi.fn(),
  changeDocument: vi.fn(),
  undoDocument: vi.fn(),
  redoDocument: vi.fn(),
}))
vi.mock('@/features/workflows/workflow-functions', () => ({
  listWorkflows: vi.fn(),
}))
vi.mock('@/features/render/render-functions', () => ({
  requestPreview: vi.fn(),
  requestThumbnails: vi.fn(),
  requestAiStep: vi.fn(),
  getPlanInputs: vi.fn(),
  getPlanInput: vi.fn(),
}))
vi.mock('@/features/jobs/follow-job', () => ({ waitForJob: vi.fn() }))
vi.mock('@/features/documents/load-picture', () => ({ loadPicture: vi.fn() }))
vi.mock('@/features/colour/sample-colour', async (original) => ({
  ...(await original<typeof import('@/features/colour/sample-colour')>()),
  samplePicture: vi.fn(),
}))

const HASH = 'c'.repeat(64)
const view = documentView()
const SOURCE_ID = view.source.id
const LAYER_ID = view.pipeline.steps[0]?.id ?? ''

function inputs(): PlanInputs {
  return {
    ...emptyPlanInputs(),
    images: { [SOURCE_ID]: { contentHash: HASH, width: 10, height: 10 } },
  }
}

function bitmap(width: number, height: number): ImageBitmap {
  return { width, height, close: () => undefined } as unknown as ImageBitmap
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
    result: {
      kind: JobKind.Preview,
      key,
      width: 10,
      height: 10,
      pendingStepIds: [],
      waitingLayerIds: [],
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
  vi.mocked(listWorkflows).mockResolvedValue([])
  vi.mocked(listDocuments).mockResolvedValue([])
  vi.mocked(getDocument).mockResolvedValue(view)
  vi.mocked(getPlanInputs).mockResolvedValue(inputs())
  vi.mocked(getPlanInput).mockResolvedValue(inputs())
  vi.mocked(requestPreview).mockResolvedValue({ id: 'preview-job' } as never)
  vi.mocked(requestThumbnails).mockReturnValue(new Promise(() => undefined))
  vi.mocked(waitForJob).mockImplementation(async () =>
    previewJob(plannedServerKey() ?? 'none'),
  )
  vi.mocked(loadPicture).mockImplementation(async () => ({
    bitmap: bitmap(10, 10),
    size: { width: 10, height: 10 },
  }))
  engine.render.mockImplementation(async () => ({ width: 10, height: 10 }))
  engine.frame.mockImplementation(async () => bitmap(10, 10))
})

afterEach(() => {
  vi.restoreAllMocks()
  vi.resetAllMocks()
  vi.unstubAllGlobals()
})

describe('the canvas on the browser engine (section 4 of the browser preview to-do)', () => {
  it('shows the engine’s picture of a pipeline it can draw, asking the server for no picture', async () => {
    vi.mocked(getDocument).mockResolvedValue({
      ...view,
      source: null,
      sources: [],
      pipeline: pipelineOf(),
    })

    await renderApp(`/documents/${DOCUMENT_ID}`)

    await waitFor(() =>
      expect(enginePicture()).toHaveAttribute(
        'data-picture-key',
        expect.stringMatching(/^fill:/),
      ),
    )
    expect(enginePicture().tagName).toBe('CANVAS')
    expect(requestPreview).not.toHaveBeenCalled()
    expect(screen.queryByText('Rendering…')).not.toBeInTheDocument()
  })

  it('draws the server’s picture through a step the browser cannot draw (decision 5)', async () => {
    await renderApp(`/documents/${DOCUMENT_ID}`)

    await waitFor(() =>
      expect(enginePicture()).toHaveAttribute(
        'data-picture-key',
        `server:${plannedServerKey()}`,
      ),
    )
    expect(requestPreview).toHaveBeenCalledWith({
      data: { documentId: DOCUMENT_ID, throughStepId: LAYER_ID },
    })
    expect(screen.queryByText('Rendering…')).not.toBeInTheDocument()
  })

  it('says it is rendering while the server’s picture is not the one the browser planned', async () => {
    vi.mocked(waitForJob).mockImplementation(async () =>
      previewJob('d'.repeat(64)),
    )

    await renderApp(`/documents/${DOCUMENT_ID}`)

    await waitFor(() =>
      expect(enginePicture()).toHaveAttribute(
        'data-picture-key',
        `server:${'d'.repeat(64)}`,
      ),
    )
    expect(screen.getByText('Rendering…')).toBeInTheDocument()
  })

  it('lets the eyedropper pick from the engine’s own pixels', async () => {
    vi.mocked(samplePicture).mockResolvedValue({ r: 1, g: 2, b: 3, alpha: 1 })
    const picked = vi.fn()
    await renderApp(`/documents/${DOCUMENT_ID}`)
    await waitFor(() => expect(enginePicture().tagName).toBe('CANVAS'))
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
        frame: expect.objectContaining({ key: `server:${plannedServerKey()}` }),
      },
      { x: 0.5, y: 0.25 },
    )
    expect(picked).toHaveBeenCalledWith({ r: 1, g: 2, b: 3, alpha: 1 })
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
    await waitFor(() => expect(enginePicture().tagName).toBe('CANVAS'))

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
