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

import { planInputCache, loadPlanInputs } from './browser-plan-inputs'
import { useBrowserPlanning } from './use-browser-plan'
import { useBrowserPictureStore } from '@/store/browser-picture-store'
import type { BrowserPlanned } from '@/features/documents/document-render'

const HASH = 'a'.repeat(64)

const { fetchInput } = vi.hoisted(() => ({ fetchInput: vi.fn() }))

vi.mock('./browser-plan-inputs', async () => {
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
    planInputCache.forgetChangeable()
    vi.mocked(loadPlanInputs).mockResolvedValue(undefined)
    fetchInput.mockImplementation(async (query: PlanInputQuery) =>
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
    renderHook(() => useBrowserPlanning(DOCUMENT_ID))

    expect(planned()).toBeUndefined()
  })

  it('loads what the document plans from once, then plans the shown picture', async () => {
    const view = documentView()
    loadDocumentIntoEditor({
      ...view,
      pipeline: { ...view.pipeline, steps: [] },
    })

    const { rerender } = renderHook(() => useBrowserPlanning(DOCUMENT_ID))

    await waitFor(() =>
      expect(planned()?.plan?.start.kind).toBe(BrowserStartKind.Canvas),
    )
    rerender()
    expect(loadPlanInputs).toHaveBeenCalledTimes(1)
    expect(loadPlanInputs).toHaveBeenCalledWith(DOCUMENT_ID)
  })

  it('starts from the server through a step the browser cannot draw', async () => {
    loadDocumentIntoEditor(documentView([MEDIAN]))

    renderHook(() => useBrowserPlanning(DOCUMENT_ID))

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

    renderHook(() => useBrowserPlanning(DOCUMENT_ID))

    await waitFor(() =>
      expect(planned()?.plan?.steps.map(({ stepId }) => stepId)).toEqual([
        view.pipeline.steps[0]?.id,
      ]),
    )
    expect(planned()?.plan?.start.kind).toBe(BrowserStartKind.Canvas)
  })

  it('plans again when something it planned from changed', async () => {
    loadDocumentIntoEditor(documentView([EXTRACT]))
    renderHook(() => useBrowserPlanning(DOCUMENT_ID))
    await waitFor(() => expect(planned()?.plan).toBeDefined())
    const asked = fetchInput.mock.calls.length

    act(() => planInputCache.forgetImages())

    await waitFor(() =>
      expect(fetchInput.mock.calls.length).toBeGreaterThan(asked),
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

    renderHook(() => useBrowserPlanning(DOCUMENT_ID))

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
    fetchInput.mockRejectedValue(new Error('offline'))
    loadDocumentIntoEditor(documentView([EXTRACT]))

    renderHook(() => useBrowserPlanning(DOCUMENT_ID))

    await waitFor(() => expect(planned()?.error).toBe('offline'))
    expect(planned()?.plan).toBeUndefined()
  })

  it('loads again after a failed load', async () => {
    vi.mocked(loadPlanInputs).mockRejectedValueOnce(new Error('offline'))
    loadDocumentIntoEditor(documentView([EXTRACT]))
    const first = renderHook(() => useBrowserPlanning(DOCUMENT_ID))
    await waitFor(() => expect(planned()?.plan).toBeDefined())
    first.unmount()

    renderHook(() => useBrowserPlanning(DOCUMENT_ID))

    await waitFor(() => expect(loadPlanInputs).toHaveBeenCalledTimes(2))
  })
})
