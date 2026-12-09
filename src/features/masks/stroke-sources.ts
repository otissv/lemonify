import { renamedSelection, stepsSourceIds } from '@/features/masks/mask'
import type { Stroke } from '@/features/painting/stroke'

/** The library images a stroke reads: those of the masks loaded in the selection it was painted under (masks decision 16), in order of first use. */
export function strokeSourceIds(stroke: Stroke): string[] {
  return [...new Set(stepsSourceIds(stroke.selection?.steps ?? []))]
}

/** The stroke with the library images it reads renamed by `ids`, for a painting moved where the images have other ids. Throws a RangeError naming an image with no entry. */
export function withStrokeSourceIds(
  stroke: Stroke,
  ids: ReadonlyMap<string, string>,
): Stroke {
  return stroke.selection === undefined
    ? stroke
    : { ...stroke, selection: renamedSelection(stroke.selection, ids) }
}
