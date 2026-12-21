import type { Mask } from '@/features/masks/mask'
import type {
  BrowserRenderPlan,
  BrowserStep,
} from '@/features/pipeline/plan/browser-plan'
import type { PaintStroke } from '@/features/pipeline/plan/plan-steps'

/** A mask as the browser plan draws it: the mask, where each library image it reads is read from, and its painting's strokes. */
export interface PlannedMask {
  mask: Mask
  images: Readonly<Record<string, string>>
  painting?: ReadonlyArray<PaintStroke>
}

function ownMask(step: BrowserStep, stepId: string): PlannedMask | undefined {
  if (step.stepId !== stepId) return undefined
  const drawn = step.step
  if (drawn.kind === 'mask') return drawn
  if (drawn.kind === 'masked') return drawn.mask
  return undefined
}

function maskIn(
  steps: ReadonlyArray<BrowserStep>,
  stepId: string,
): PlannedMask | undefined {
  for (const step of steps) {
    const found =
      ownMask(step, stepId) ??
      maskIn(step.base ?? [], stepId) ??
      maskIn(step.inner ?? [], stepId)
    if (found !== undefined) return found
  }
  return undefined
}

/** The mask of a mask layer, or a step's or a group's own mask, as the browser plan draws it, at any depth; undefined when the browser does not draw it. */
export function plannedMaskOf(
  plan: BrowserRenderPlan,
  stepId: string,
): PlannedMask | undefined {
  const found = maskIn(plan.steps, stepId)
  if (found === undefined) return undefined
  return {
    mask: found.mask,
    images: found.images,
    ...(found.painting === undefined ? {} : { painting: found.painting }),
  }
}
