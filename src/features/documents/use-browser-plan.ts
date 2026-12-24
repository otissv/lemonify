import { useQuery, useQueryClient } from '@tanstack/react-query'
import { useEffect, useMemo, useState } from 'react'

import type { BrowserPlanned } from '@/features/documents/document-render'
import {
  drawingQuery,
  onDrawingChanged,
} from '@/features/documents/drawing-queries'
import { planLookups } from '@/features/documents/plan-lookups'
import { shownPicture } from '@/features/documents/shown-picture'
import { StepViewPart, stepViewOf } from '@/features/overlay/step-view'
import type { StepView } from '@/features/overlay/step-view'
import { aiStandIn } from '@/features/ai/ai-stand-ins'
import { planSteps } from '@/features/pipeline/pipeline'
import type { Pipeline } from '@/features/pipeline/pipeline'
import { shownPipeline } from '@/features/pipeline/pipeline-session'
import { browserPlan } from '@/features/pipeline/plan/browser-plan'
import type { PlannedPipeline } from '@/features/pipeline/plan/browser-plan'
import {
  outOfDateDepthIds,
  planPipeline,
} from '@/features/pipeline/plan/plan-pipeline'
import type {
  PipelinePlan,
  PlanLookups,
} from '@/features/pipeline/plan/plan-pipeline'
import { errorMessage } from '@/lib/error-message'
import { useBrowserPictureStore } from '@/store/browser-picture-store'
import { documentSession, usePipelineStore } from '@/store/pipeline-store'
import { useUiStore } from '@/store/ui-store'

const PLAN_FAILED = 'The picture could not be planned.'

/** Gives the tab what the document plans from, in one request, each time it is opened. Planning goes on without it: what is missing is asked for one at a time. */
function useInputsLoaded(documentId: string): boolean {
  const client = useQueryClient()
  const { isFetchedAfterMount } = useQuery({
    ...drawingQuery(client, documentId),
    refetchOnMount: 'always',
  })
  return isFetchedAfterMount
}

/** Counts the times what the tab plans from changed, so plans made from it are made again. */
export function useInputsVersion(): number {
  const client = useQueryClient()
  const [version, setVersion] = useState(0)

  useEffect(
    () => onDrawingChanged(client, () => setVersion((last) => last + 1)),
    [client],
  )

  return version
}

interface Shown {
  pipeline: Pipeline
  view: StepView | undefined
  picture: PlannedPipeline | undefined
}

/** What the whole pipeline waits for and leaves out, as the server's preview says it. */
function reportOf(
  plan: Pick<
    PipelinePlan,
    'pending' | 'waitingLayerIds' | 'skipped' | 'depthSteps'
  >,
): Pick<
  BrowserPlanned,
  'pendingStepIds' | 'waitingLayerIds' | 'outOfDateDepthIds' | 'problems'
> {
  return {
    pendingStepIds: plan.pending.map(({ step }) => step.id),
    waitingLayerIds: [...plan.waitingLayerIds],
    outOfDateDepthIds: outOfDateDepthIds(plan),
    problems: [...plan.skipped],
  }
}

/** Plans the shown picture, and the whole pipeline too when a step picture is shown, for what it waits for. */
async function plan(
  shown: Shown,
  lookups: PlanLookups,
): Promise<BrowserPlanned> {
  const { pipeline, view, picture } = shown
  if (picture === undefined) {
    const whole = await planPipeline(
      pipeline.canvas,
      planSteps(pipeline),
      lookups,
      {
        standIn: aiStandIn,
      },
    )
    return { view, ...reportOf(whole) }
  }
  const drawn = await browserPlan(picture, lookups)
  if (view === undefined) return { plan: drawn, view, ...reportOf(drawn) }
  const whole = await planPipeline(
    pipeline.canvas,
    planSteps(pipeline),
    lookups,
    {
      standIn: aiStandIn,
    },
  )
  return { plan: drawn, view, ...reportOf(whole) }
}

/**
 * Plans in the browser the picture the canvas shows, as the document stands
 * with the edits not yet confirmed (section 3 of the browser preview to-do),
 * and plans it again when the pipeline, the step viewed or what it was planned
 * from changes. The plan goes to the browser picture store, for the engine
 * and for everything that says what the picture waits for.
 */
export function useBrowserPlanning(documentId: string): void {
  const session = usePipelineStore((state) =>
    documentSession(state, documentId),
  )
  const selectedId = useUiStore((state) => state.selectedSteps[documentId])
  const part = useUiStore((state) => state.stepViews[documentId])
  const setBrowserPlan = useBrowserPictureStore((state) => state.setBrowserPlan)
  const client = useQueryClient()
  const loaded = useInputsLoaded(documentId)
  const version = useInputsVersion()

  const shown = useMemo((): Shown | undefined => {
    if (session === undefined) return undefined
    const pipeline = shownPipeline(session)
    const view = stepViewOf(selectedId, pipeline, part ?? StepViewPart.Tool)
    return { pipeline, view, picture: shownPicture(pipeline, view) }
  }, [session, selectedId, part])

  // biome-ignore lint/correctness/useExhaustiveDependencies: a new version means what the plan was made from changed
  useEffect(() => {
    if (!loaded || shown === undefined) return
    let current = true
    plan(shown, planLookups(client, documentId)).then(
      (planned) => {
        if (current) setBrowserPlan(documentId, planned)
      },
      (error: unknown) => {
        if (!current) return
        setBrowserPlan(documentId, {
          view: shown.view,
          pendingStepIds: [],
          waitingLayerIds: [],
          outOfDateDepthIds: [],
          problems: [],
          error: errorMessage(error, PLAN_FAILED),
        })
      },
    )
    return () => {
      current = false
    }
  }, [client, documentId, loaded, shown, version, setBrowserPlan])
}

/** The browser's plan of a document's shown picture, once it is planned. */
export function useBrowserPlanned(
  documentId: string,
): BrowserPlanned | undefined {
  return useBrowserPictureStore((state) => state.browserPlans[documentId])
}
