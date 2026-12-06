import { strokeVersion } from '@/features/render-engine/versions/selected-versions'
import type { Stroke } from '@/features/painting/stroke'
import type {
  BrowserRenderPlan,
  BrowserStep,
} from '@/features/pipeline/plan/browser-plan'
import { BROWSER_VERSIONS } from '@/features/pipeline/plan/browser-versions'
import type { BrowserVersions } from '@/features/pipeline/plan/browser-versions'

/** The stroke being drawn on a layer, as it will be saved, and how many times it has changed, which names each change. */
export interface LiveStroke {
  stepId: string
  stroke: Stroke
  revision: number
}

/** The step with the stroke added, or undefined when it is not the layer the stroke is on, or cannot draw it. */
function withStroke(
  step: BrowserStep,
  live: LiveStroke,
  versions: BrowserVersions,
): BrowserStep | 'saved' | undefined {
  const layer = step.step
  if (step.stepId !== live.stepId || layer.kind !== 'layer') return undefined
  const painting = layer.painting ?? []
  if (painting.some(({ stroke }) => stroke.id === live.stroke.id))
    return 'saved'
  const version = strokeVersion(versions.strokes, live.stroke)
  if (version === undefined) return undefined
  const under = painting.at(-1)?.digest ?? ''
  return {
    ...step,
    step: {
      ...layer,
      painting: [
        ...painting,
        {
          stroke: live.stroke,
          digest: `${under}/live/${live.stroke.id}/${live.revision}`,
        },
      ],
    },
    strokes: [...(step.strokes ?? []), version],
  }
}

type Found = ReadonlyArray<BrowserStep> | 'saved' | undefined

/** The step with the stroke added on its layer, at any depth inside it. */
function stepWith(
  step: BrowserStep,
  live: LiveStroke,
  versions: BrowserVersions,
): BrowserStep | 'saved' | undefined {
  const own = withStroke(step, live, versions)
  if (own !== undefined) return own
  const base = stepsWith(step.base ?? [], live, versions)
  if (base === 'saved') return base
  if (base !== undefined) return { ...step, base }
  const inner = stepsWith(step.inner ?? [], live, versions)
  if (inner === undefined || inner === 'saved') return inner
  return { ...step, inner }
}

/** The steps with the stroke added on its layer, at any depth. */
function stepsWith(
  steps: ReadonlyArray<BrowserStep>,
  live: LiveStroke,
  versions: BrowserVersions,
): Found {
  for (const [index, step] of steps.entries()) {
    const changed = stepWith(step, live, versions)
    if (changed === undefined) continue
    if (changed === 'saved') return 'saved'
    return [...steps.slice(0, index), changed, ...steps.slice(index + 1)]
  }
  return undefined
}

/** The plan with one stroke added to its layer's painting; the plan itself once the stroke is saved in it, and undefined when the browser does not draw it. */
function withLiveStroke(
  plan: BrowserRenderPlan,
  live: LiveStroke,
  versions: BrowserVersions,
): BrowserRenderPlan | undefined {
  const steps = stepsWith(plan.steps, live, versions)
  if (steps === undefined) return undefined
  if (steps === 'saved') return plan
  return { ...plan, steps }
}

/**
 * The plan with the strokes drawn and not yet saved added to their layers'
 * paintings in the order they were drawn, so the engine draws them as they
 * will be saved (decision 24 of the browser preview to-do), each named anew at
 * each change so only the strokes from its checkpoint on are drawn again. A
 * stroke the plan has saved is left as the plan has it. Undefined when the
 * browser does not draw one of their layers, or not with its tool.
 */
export function withLiveStrokes(
  plan: BrowserRenderPlan,
  strokes: ReadonlyArray<LiveStroke>,
  versions: BrowserVersions = BROWSER_VERSIONS,
): BrowserRenderPlan | undefined {
  let drawn = plan
  for (const live of strokes) {
    const next = withLiveStroke(drawn, live, versions)
    if (next === undefined) return undefined
    drawn = next
  }
  return drawn
}

/** Whether the engine draws the strokes being drawn with the plan, so the canvas needs no rough line for them. */
export function drawsLive(
  plan: BrowserRenderPlan,
  strokes: ReadonlyArray<LiveStroke>,
  versions: BrowserVersions = BROWSER_VERSIONS,
): boolean {
  return withLiveStrokes(plan, strokes, versions) !== undefined
}

/** Whether the plan has the stroke saved on its layer, so it is no longer being drawn. */
export function isSavedIn(plan: BrowserRenderPlan, live: LiveStroke): boolean {
  return stepsWith(plan.steps, live, BROWSER_VERSIONS) === 'saved'
}
