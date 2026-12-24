import { act, renderHook, waitFor } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import { createAiStep, createSharpStep } from '@/features/pipeline/pipeline'
import { BrowserStartKind } from '@/features/pipeline/plan/browser-plan'
import type {
  PlanInputQuery,
  PlanInputs,
} from '@/features/pipeline/plan/plan-inputs'
import { AiToolId } from '@/features/ai/ai-tools'
import { StepViewPart } from '@/features/overlay/step-view'
import { resetStores } from '@/store/reset-stores'
import { useUiStore } from '@/store/ui-store'
import {
  DOCUMENT_ID,
  documentView,
  loadDocumentIntoEditor,
} from '@/test/document-fixtures'

import {
  getDrawing,
  getDrawingPart,
} from '@/features/documents/documents-client'
import { imagesDrawnChanged } from '@/features/documents/drawing-queries'
import { emptyPlanInputs } from '@/features/pipeline/plan/plan-inputs'
import { queryWrapper, refusal } from '@/test/query-wrapper'

import { useBrowserPlanning } from './use-browser-plan'
import { useBrowserPictureStore } from '@/store/browser-picture-store'
import type { BrowserPlanned } from '@/features/documents/document-render'

const HASH = 'a'.repeat(64)

vi.mock('@/features/documents/documents-client', () => ({
  getDrawing: vi.fn(),
  getDrawingPart: vi.fn(),
}))

function planning(tab = queryWrapper()) {
  return renderHook(() => useBrowserPlanning(DOCUMENT_ID), tab)
}

function imageAnswer(id: string): PlanInputs {
  return {
    images: { [id]: { contentHash: HASH, width: 10, height: 10 } },
    documents: {},
    workflows: {},
    paintings: {},
    aiResults: {},
    depths: {},
    luts: {},
  }
}

const EXTRACT = createSharpStep('extract', {
  left: 0,
  top: 0,
  width: 5,
  height: 5,
})
/** A step the browser has no version of, which the server draws (decision 5). */
const MEDIAN = createSharpStep('median', { size: 3 })

function planned(): BrowserPlanned | undefined {
  return useBrowserPictureStore.getState().browserPlans[DOCUMENT_ID]
}

describe('useBrowserPlanning', () => {
  beforeEach(() => {
    resetStores()
    vi.mocked(getDrawing).mockResolvedValue(emptyPlanInputs())
    vi.mocked(getDrawingPart).mockImplementation(
      async (query: PlanInputQuery) =>
        query.kind === 'ai-result'
          ? {
              ...imageAnswer('none'),
              images: {},
              aiResults: { [query.key]: false },
            }
          : imageAnswer(
              'id' in query
                ? query.id
                : 'head' in query
                  ? query.head
                  : query.digest,
            ),
    )
  })

  afterEach(() => {
    vi.resetAllMocks()
  })

  it('plans nothing until the document is open', () => {
    planning()

    expect(planned()).toBeUndefined()
  })

  it('loads what the document plans from once, then plans the shown picture', async () => {
    const view = documentView()
    loadDocumentIntoEditor({
      ...view,
      pipeline: { ...view.pipeline, steps: [] },
    })

    const { rerender } = planning()

    await waitFor(() =>
      expect(planned()?.plan?.start.kind).toBe(BrowserStartKind.Canvas),
    )
    rerender()
    expect(getDrawing).toHaveBeenCalledTimes(1)
    expect(getDrawing).toHaveBeenCalledWith(DOCUMENT_ID)
  })

  it('starts from the server through a step the browser cannot draw', async () => {
    loadDocumentIntoEditor(documentView([MEDIAN]))

    planning()

    await waitFor(() =>
      expect(planned()?.plan?.start).toMatchObject({
        kind: BrowserStartKind.Server,
        throughStepId: MEDIAN.id,
      }),
    )
  })

  it('plans the step picture the canvas shows', async () => {
    const view = documentView([EXTRACT])
    loadDocumentIntoEditor(view)
    act(() => {
      useUiStore.getState().selectStep(DOCUMENT_ID, EXTRACT.id)
      useUiStore.getState().setStepView(DOCUMENT_ID, StepViewPart.Tool)
    })

    planning()

    await waitFor(() =>
      expect(planned()?.plan?.steps.map(({ stepId }) => stepId)).toEqual([
        view.pipeline.steps[0]?.id,
      ]),
    )
    expect(planned()?.plan?.start.kind).toBe(BrowserStartKind.Canvas)
  })

  it('plans again when something it planned from changed', async () => {
    loadDocumentIntoEditor(documentView([EXTRACT]))
    const tab = queryWrapper()
    planning(tab)
    await waitFor(() => expect(planned()?.plan).toBeDefined())
    const asked = vi.mocked(getDrawingPart).mock.calls.length

    act(() => imagesDrawnChanged(tab.client))

    await waitFor(() =>
      expect(vi.mocked(getDrawingPart).mock.calls.length).toBeGreaterThan(
        asked,
      ),
    )
  })

  it('says what the whole pipeline waits for and leaves out, while a step picture is shown', async () => {
    const ai = createAiStep({
      tool: AiToolId.Upscale,
      settings: { model: 'm', scale: 4, iterations: 1, tta: false },
    })
    const view = documentView([EXTRACT, ai])
    loadDocumentIntoEditor(view)
    act(() => {
      useUiStore.getState().selectStep(DOCUMENT_ID, EXTRACT.id)
      useUiStore.getState().setStepView(DOCUMENT_ID, StepViewPart.Output)
    })

    planning()

    await waitFor(() =>
      expect(planned()).toMatchObject({
        view: { stepId: EXTRACT.id, part: StepViewPart.Output },
        pendingStepIds: [ai.id],
        waitingLayerIds: [],
        outOfDateDepthIds: [],
        problems: [],
      }),
    )
    expect(planned()?.plan?.pending).toEqual([])
  })

  it('says why it could not plan', async () => {
    vi.mocked(getDrawingPart).mockRejectedValue(refusal('refused'))
    loadDocumentIntoEditor(documentView([EXTRACT]))

    planning()

    await waitFor(() => expect(planned()?.error).toBe('refused'))
    expect(planned()?.plan).toBeUndefined()
  })

  it('loads again after a failed load', async () => {
    vi.mocked(getDrawing).mockRejectedValueOnce(new Error('offline'))
    loadDocumentIntoEditor(documentView([EXTRACT]))
    const tab = queryWrapper()
    const first = planning(tab)
    await waitFor(() => expect(planned()?.plan).toBeDefined())
    first.unmount()

    planning(tab)

    await waitFor(() => expect(getDrawing).toHaveBeenCalledTimes(2))
  })
})
