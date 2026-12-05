import type { BrushStroke, Stroke } from '@/features/painting/stroke'

/** The stroke as a brush stroke, for a test that expects one; fails the test for a fill. */
export function brushStroke(stroke: Stroke | undefined): BrushStroke {
  if (stroke === undefined || stroke.tool === 'fill') {
    throw new Error('Expected a brush stroke.')
  }
  return stroke
}
