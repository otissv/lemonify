import { isBrushStroke } from '@/features/painting/stroke'
import type { BrushStroke, Stroke } from '@/features/painting/stroke'

/** The stroke as a brush stroke, for a test that expects one; fails the test for an area stroke. */
export function brushStroke(stroke: Stroke | undefined): BrushStroke {
  if (stroke === undefined || !isBrushStroke(stroke)) {
    throw new Error('Expected a brush stroke.')
  }
  return stroke
}
