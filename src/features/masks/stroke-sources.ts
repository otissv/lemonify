import {
  maskSourceIds,
  renamedSelection,
  stepsSourceIds,
  withMaskSourceIds,
} from '@/features/masks/mask'
import type { Stroke } from '@/features/painting/stroke'

/** The library images a stroke reads: those of the mask it applies (masks decision 15) and of the masks loaded in the selection it was painted under (decision 16), in order of first use. */
export function strokeSourceIds(stroke: Stroke): string[] {
  const applied =
    stroke.tool === 'clear' && stroke.mask !== undefined
      ? maskSourceIds(stroke.mask.mask)
      : []
  return [
    ...new Set([...applied, ...stepsSourceIds(stroke.selection?.steps ?? [])]),
  ]
}

/** The stroke with the library images it reads renamed by `ids`, for a painting moved where the images have other ids. Throws a RangeError naming an image with no entry. */
export function withStrokeSourceIds(
  stroke: Stroke,
  ids: ReadonlyMap<string, string>,
): Stroke {
  const selected =
    stroke.selection === undefined
      ? stroke
      : { ...stroke, selection: renamedSelection(stroke.selection, ids) }
  if (selected.tool !== 'clear' || selected.mask === undefined) return selected
  return {
    ...selected,
    mask: {
      ...selected.mask,
      mask: withMaskSourceIds(selected.mask.mask, ids),
    },
  }
}
