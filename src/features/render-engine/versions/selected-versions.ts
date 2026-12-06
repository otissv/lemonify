import { selectionCoverage } from '@/features/painting/selection-coverage'
import type { Stroke, StrokeTool } from '@/features/painting/stroke'
import { StrokeReach } from '@/features/render-engine/browser-version'
import type { StrokeVersion } from '@/features/render-engine/browser-version'
import { StrokeDrawKind } from '@/features/render-engine/stroke-draws'
import type { StrokeDraw } from '@/features/render-engine/stroke-draws'
import { workedOutOnce } from '@/features/render-engine/versions/stroke-versions'
import {
  maskReadsOnlyItself,
  stepsReadOnlyThemselves,
} from '@/features/render-engine/pictures/masked-picture'

const SELECTED = new WeakMap<StrokeVersion, StrokeVersion>()

/**
 * A version drawing a stroke made under a selection (painting decision 41)
 * as the server's `paint-renderer.ts` does: the stroke drawn as its own
 * version draws it, then mixed with the picture before it by how much the
 * selection covers each pixel (`selectionCoverage`, which the server uses
 * too). A stroke that reaches only its own pixels is drawn on its own over
 * the whole part at once, as a fill is, since the server draws it outside
 * any run. Made once for each version, so what it works out is kept.
 */
export function selectedVersion(version: StrokeVersion): StrokeVersion {
  const known = SELECTED.get(version)
  if (known !== undefined) return known
  const made = workedOutOnce({
    ...version,
    reach:
      version.reach === StrokeReach.Local ? StrokeReach.Whole : version.reach,
    draw(stroke, place): StrokeDraw | undefined {
      const inner = version.draw(stroke, place)
      const { selection } = stroke
      if (selection === undefined || inner === undefined) return inner
      if (inner.kind === StrokeDrawKind.Selected) return inner
      return {
        kind: StrokeDrawKind.Selected,
        inner,
        mask: selectionCoverage(
          selection,
          stroke.clip,
          place.scale,
          place.area,
        ),
      }
    },
  })
  SELECTED.set(version, made)
  return made
}

/** How the engines draw a stroke: its tool's version, made to keep to the selection when the stroke was made under one; undefined when its tool has no version. */
export function strokeVersion(
  strokes: Partial<Record<StrokeTool, StrokeVersion>>,
  stroke: Stroke,
): StrokeVersion | undefined {
  const version = strokes[stroke.tool]
  if (
    stroke.tool === 'clear' &&
    stroke.mask !== undefined &&
    !maskReadsOnlyItself(stroke.mask.mask)
  )
    return undefined
  if (version === undefined || stroke.selection === undefined) return version
  if (!stepsReadOnlyThemselves(stroke.selection.steps)) return undefined
  return selectedVersion(version)
}
