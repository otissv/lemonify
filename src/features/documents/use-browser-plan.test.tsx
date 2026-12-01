import { act, renderHook, waitFor } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import { createSharpStep } from '@/features/pipeline/pipeline'
import { BrowserStartKind } from '@/features/pipeline/plan/browser-plan'
import type { PlanInputs } from '@/features/pipeline/plan/plan-inputs'
import { StepViewPart } from '@/features/overlay/step-view'
import { resetStores } from '@/store/reset-stores'
import { useUiStore } from '@/store/ui-store'
import {
  DOCUMENT_ID,
  documentView,
  loadDocumentIntoEditor,
} from '@/test/document-fixtures'

import { planInputCache, loadPlanInputs } from './browser-plan-inputs'
import { useBrowserPlan } from './use-browser-plan'

const HASH = 'a'.repeat(64)

const { fetchInput } = vi.hoisted(() => ({ fetchInput: vi.fn() }))

vi.mock('./browser-plan-inputs', async () => {
  const { PlanInputCache: Cache } = await import(
    '@/features/pipeline/plan/plan-input-cache'
  )
  return {
    planInputCache: new Cache(fetchInput),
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
  }
}

const EXTRACT = createSharpStep('extract', {
  left: 0,
  top: 0,
  width: 5,
  height: 5,
})

describe('useBrowserPlan', () => {
  beforeEach(() => {
    resetStores()
    planInputCache.forgetChangeable()
    vi.mocked(loadPlanInputs).mockResolvedValue(undefined)
    fetchInput.mockImplementation(async (query: { id: string }) =>
      imageAnswer(query.id),
    )
  })

  afterEach(() => {
    vi.resetAllMocks()
  })

  it('plans nothing until the document is open', () => {
    const { result } = renderHook(() => useBrowserPlan(DOCUMENT_ID))

    expect(result.current).toEqual({ plan: undefined, error: undefined })
  })

  it('loads what the document plans from once, then plans the shown picture', async () => {
    const view = documentView()
    loadDocumentIntoEditor({
      ...view,
      pipeline: { ...view.pipeline, steps: [] },
    })

    const { result, rerender } = renderHook(() => useBrowserPlan(DOCUMENT_ID))

    await waitFor(() =>
      expect(result.current.plan?.start.kind).toBe(BrowserStartKind.Canvas),
    )
    rerender()
    expect(loadPlanInputs).toHaveBeenCalledTimes(1)
    expect(loadPlanInputs).toHaveBeenCalledWith(DOCUMENT_ID)
  })

  it('starts from the server through a step the browser cannot draw', async () => {
    loadDocumentIntoEditor(documentView([EXTRACT]))

    const { result } = renderHook(() => useBrowserPlan(DOCUMENT_ID))

    await waitFor(() =>
      expect(result.current.plan?.start).toMatchObject({
        kind: BrowserStartKind.Server,
        throughStepId: EXTRACT.id,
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

    const { result } = renderHook(() => useBrowserPlan(DOCUMENT_ID))

    await waitFor(() =>
      expect(result.current.plan?.start).toMatchObject({
        kind: BrowserStartKind.Server,
        throughStepId: view.pipeline.steps[0]?.id,
      }),
    )
  })

  it('plans again when something it planned from changed', async () => {
    loadDocumentIntoEditor(documentView([EXTRACT]))
    const { result } = renderHook(() => useBrowserPlan(DOCUMENT_ID))
    await waitFor(() => expect(result.current.plan).toBeDefined())
    const asked = fetchInput.mock.calls.length

    act(() => planInputCache.forgetImages())

    await waitFor(() =>
      expect(fetchInput.mock.calls.length).toBeGreaterThan(asked),
    )
  })

  it('says why it could not plan', async () => {
    fetchInput.mockRejectedValue(new Error('offline'))
    loadDocumentIntoEditor(documentView([EXTRACT]))

    const { result } = renderHook(() => useBrowserPlan(DOCUMENT_ID))

    await waitFor(() => expect(result.current.error).toBe('offline'))
    expect(result.current.plan).toBeUndefined()
  })

  it('loads again after a failed load', async () => {
    vi.mocked(loadPlanInputs).mockRejectedValueOnce(new Error('offline'))
    loadDocumentIntoEditor(documentView([EXTRACT]))
    const first = renderHook(() => useBrowserPlan(DOCUMENT_ID))
    await waitFor(() => expect(first.result.current.plan).toBeDefined())
    first.unmount()

    renderHook(() => useBrowserPlan(DOCUMENT_ID))

    await waitFor(() => expect(loadPlanInputs).toHaveBeenCalledTimes(2))
  })
})
