import { useEffect, useMemo, useState } from 'react'

import {
  loadPlanInputs,
  planInputCache,
} from '@/features/documents/browser-plan-inputs'
import { shownPicture } from '@/features/documents/shown-picture'
import { StepViewPart, stepViewOf } from '@/features/overlay/step-view'
import { shownPipeline } from '@/features/pipeline/pipeline-session'
import { browserPlan } from '@/features/pipeline/plan/browser-plan'
import type { BrowserRenderPlan } from '@/features/pipeline/plan/browser-plan'
import { browserLookups } from '@/features/pipeline/plan/plan-input-cache'
import { errorMessage } from '@/lib/error-message'
import { documentSession, usePipelineStore } from '@/store/pipeline-store'
import { useUiStore } from '@/store/ui-store'

const PLAN_FAILED = 'The picture could not be planned.'

const LOOKUPS = browserLookups(planInputCache)

export interface BrowserPlanState {
  /** What the browser draws for the picture the canvas shows. Undefined until it is planned. */
  plan: BrowserRenderPlan | undefined
  /** Why the picture could not be planned. */
  error: string | undefined
}

const NOT_PLANNED: BrowserPlanState = { plan: undefined, error: undefined }

interface PlannedFor extends BrowserPlanState {
  documentId: string
}

/** Gives the tab what the document plans from, in one request, each time it is opened. Planning goes on without it: what is missing is asked for one at a time. */
function useInputsLoaded(documentId: string): boolean {
  const [loadedFor, setLoadedFor] = useState<string>()

  useEffect(() => {
    let current = true
    void loadPlanInputs(documentId)
      .catch(() => undefined)
      .then(() => {
        if (current) setLoadedFor(documentId)
      })
    return () => {
      current = false
    }
  }, [documentId])

  return loadedFor === documentId
}

/** Counts the times what the tab plans from changed, so plans made from it are made again. */
function useInputsVersion(): number {
  const [version, setVersion] = useState(0)

  useEffect(
    () => planInputCache.subscribe(() => setVersion((last) => last + 1)),
    [],
  )

  return version
}

/**
 * Plans in the browser the picture the canvas shows, as the document stands
 * with the edits not yet confirmed (section 3 of the browser preview to-do),
 * and plans it again when the pipeline, the step viewed or what it was planned
 * from changes.
 */
export function useBrowserPlan(documentId: string): BrowserPlanState {
  const session = usePipelineStore((state) =>
    documentSession(state, documentId),
  )
  const selectedId = useUiStore((state) => state.selectedSteps[documentId])
  const part = useUiStore((state) => state.stepViews[documentId])
  const loaded = useInputsLoaded(documentId)
  const version = useInputsVersion()
  const [planned, setPlanned] = useState<PlannedFor>()

  const shown = useMemo(() => {
    if (session === undefined) return undefined
    const pipeline = shownPipeline(session)
    const view = stepViewOf(selectedId, pipeline, part ?? StepViewPart.Tool)
    return shownPicture(pipeline, view)
  }, [session, selectedId, part])

  // biome-ignore lint/correctness/useExhaustiveDependencies: a new version means what the plan was made from changed
  useEffect(() => {
    if (!loaded) return
    if (shown === undefined) {
      setPlanned({ documentId, ...NOT_PLANNED })
      return
    }
    let current = true
    browserPlan(shown, LOOKUPS).then(
      (plan) => {
        if (current) setPlanned({ documentId, plan, error: undefined })
      },
      (error: unknown) => {
        if (!current) return
        const message = errorMessage(error, PLAN_FAILED)
        setPlanned({ documentId, plan: undefined, error: message })
      },
    )
    return () => {
      current = false
    }
  }, [documentId, loaded, shown, version])

  if (planned?.documentId !== documentId) return NOT_PLANNED
  return { plan: planned.plan, error: planned.error }
}
