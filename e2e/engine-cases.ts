import { BROWSER_VERSIONS } from '../src/features/pipeline/plan/browser-versions.ts'
import type { BrowserVersions } from '../src/features/pipeline/plan/browser-versions.ts'
import {
  SHARP_OP_PREVIEW,
  isSharpOpName,
} from '../src/features/pipeline/plan/sharp-op-preview.ts'
import type { StepSpec, ToolCase } from './case-types.ts'

const IMAGE_LAYER = 'image-layer'

function drawn(step: StepSpec, versions: BrowserVersions): boolean {
  if (step.kind === IMAGE_LAYER)
    return versions.layers[IMAGE_LAYER] !== undefined
  if (!isSharpOpName(step.op)) return false
  return (
    versions.sharp[step.op] !== undefined &&
    !('cannotScale' in SHARP_OP_PREVIEW[step.op])
  )
}

/**
 * Whether the browser engines draw a case's whole picture: its base image
 * layer and every step have a browser version and can be scaled (decisions
 * 5 and 14 of the browser preview to-do). These are the cases the parity
 * check renders in every engine and browser (decisions 15 and 19).
 */
export function drawnInBrowser(
  toolCase: ToolCase,
  versions: BrowserVersions = BROWSER_VERSIONS,
): boolean {
  if (versions.layers[IMAGE_LAYER] === undefined) return false
  return toolCase.steps.every((step) => drawn(step, versions))
}
