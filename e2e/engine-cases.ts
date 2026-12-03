import { createSharpStep } from '../src/features/pipeline/pipeline.ts'
import { BROWSER_VERSIONS } from '../src/features/pipeline/plan/browser-versions.ts'
import type { BrowserVersions } from '../src/features/pipeline/plan/browser-versions.ts'
import { stepBlendSchema } from '../src/features/pipeline/step-blend.ts'
import { isSharpOpName } from '../src/lib/images/sharp/ops.ts'
import type { StepSpec, ToolCase } from './case-types.ts'

const IMAGE_LAYER = 'image-layer'

/** Whether the browser draws a step: its kind has a browser version, and that version takes its options (decision 31 of the browser preview to-do). */
function drawn(step: StepSpec, versions: BrowserVersions): boolean {
  if (step.kind === IMAGE_LAYER)
    return versions.layers[IMAGE_LAYER] !== undefined
  if (!isSharpOpName(step.op)) return false
  const version = versions.sharp[step.op]
  if (version === undefined) return false
  const sharpStep = createSharpStep(step.op, step.options)
  const blended =
    step.blend === undefined
      ? sharpStep
      : { ...sharpStep, blend: stepBlendSchema.parse(step.blend) }
  return version.accepts?.(blended) !== false
}

/**
 * Whether the browser engines draw a case's whole picture: its base image
 * layer and every step (decisions 5 and 31 of the browser preview to-do).
 * These are the cases the parity check renders in every engine and browser
 * (decisions 15 and 19).
 */
export function drawnInBrowser(
  toolCase: ToolCase,
  versions: BrowserVersions = BROWSER_VERSIONS,
): boolean {
  if (versions.layers[IMAGE_LAYER] === undefined) return false
  return toolCase.steps.every((step) => drawn(step, versions))
}
