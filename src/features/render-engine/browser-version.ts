import type { PlanEngineStep } from '@/features/pipeline/plan/plan-steps'
import type { PassNode } from '@/features/render-engine/render-graph'
import type { TextureSize } from '@/features/render-engine/renderer'

/** A picture in the render graph: the key of the node that makes it, and its size. */
export interface DrawnPicture extends TextureSize {
  key: string
}

/**
 * How the browser engines draw one kind of step on the picture as it stands:
 * the passes it adds to the render graph, the last of which makes the step's
 * picture. Each step kind and Sharp operation gets one once every engine
 * passes its parity check (sections 5 and 6 of the browser preview to-do).
 */
export interface BrowserVersion {
  passes(step: PlanEngineStep, input: DrawnPicture): ReadonlyArray<PassNode>
}
