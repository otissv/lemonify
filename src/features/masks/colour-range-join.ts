import type { SelectionShapeMode } from '@/features/painting/selection'
import type { SelectionMode } from '@/features/painting/selection-modes'

/** How a mask part joins the list, as the mask's options name it. */
export const JOIN_CHOICES: ReadonlyArray<{
  value: SelectionMode
  label: string
}> = [
  { value: 'add', label: 'Add' },
  { value: 'subtract', label: 'Subtract' },
  { value: 'intersect', label: 'Intersect' },
]

/** How a shape joins a selection, a new selection first. */
export const SHAPE_JOIN_CHOICES: ReadonlyArray<{
  value: SelectionShapeMode
  label: string
}> = [{ value: 'new', label: 'New' }, ...JOIN_CHOICES]
