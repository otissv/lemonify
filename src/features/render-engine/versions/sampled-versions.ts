import { dabsAlong } from '@/features/painting/dabs'
import {
  HEAL_MARGIN,
  healSolveStep,
  sampledArea,
  shiftedBox,
  sourceOffset,
  widenedBox,
} from '@/features/painting/sampled-strokes'
import type { SampledStroke } from '@/features/painting/sampled-strokes'
import type { Stroke } from '@/features/painting/stroke'
import {
  intersectBoxes,
  strokeBox,
  svgRounded,
} from '@/features/painting/stroke-geometry'
import type { Box } from '@/features/painting/stroke-geometry'
import { workedDabs } from '@/features/painting/worked-dabs'
import {
  StrokeReach,
  SurfaceGrowth,
} from '@/features/render-engine/browser-version'
import type {
  StrokePlace,
  StrokeVersion,
} from '@/features/render-engine/browser-version'
import { RenderPlanError } from '@/features/render-engine/render-engine-errors'
import {
  DAB_NUMBERS,
  StrokeDrawKind,
} from '@/features/render-engine/stroke-draws'
import type { CloneDraw, HealDraw } from '@/features/render-engine/stroke-draws'
import {
  allOver,
  asIs,
  clipIn,
  workedOutOnce,
} from '@/features/render-engine/versions/stroke-versions'
import { PERCENT } from '@/lib/numbers'

function sampledOf(stroke: Stroke): SampledStroke {
  if (stroke.tool !== 'clone' && stroke.tool !== 'heal') {
    throw new RenderPlanError(`A ${stroke.tool} stroke copies nothing.`)
  }
  return stroke
}

/** A box of the painting in the pixels of the part drawn. */
function within(box: Box, area: Box): Box {
  return {
    left: box.left - area.left,
    top: box.top - area.top,
    right: box.right - area.left,
    bottom: box.bottom - area.top,
  }
}

/** The dabs a live copy works out one after another, as `cloneLive` places them, in the pixels of the part drawn. */
function liveDabs(
  stroke: SampledStroke,
  { scale, area }: StrokePlace,
): Float32Array<ArrayBuffer> {
  const dabs = workedDabs(stroke, scale)
  const numbers = new Float32Array(dabs.length * DAB_NUMBERS)
  for (const [index, [x, y, radius]] of dabs.entries()) {
    numbers.set(
      [
        x * scale.x - area.left,
        y * scale.y - area.top,
        radius * scale.x,
        radius * scale.y,
      ],
      index * DAB_NUMBERS,
    )
  }
  return numbers
}

/** What a clone or heal draws on the part, without its kind; undefined when its brush misses the painting. */
function sampledDraw(
  stroke: SampledStroke,
  place: StrokePlace,
): Omit<CloneDraw, 'kind'> | undefined {
  const { scale, area, surface } = place
  const brushBox = strokeBox(stroke, scale)
  const box =
    brushBox === undefined ? undefined : intersectBoxes(brushBox, surface)
  if (box === undefined) return undefined
  const { hardness, flow, opacity } = stroke.brush
  return {
    live: stroke.sampling === 'live',
    offset: [...sourceOffset(stroke, scale)],
    hardness: hardness / PERCENT,
    flow: flow / PERCENT,
    opacity: opacity / PERCENT,
    clip: clipIn(stroke, scale, area, svgRounded),
    liveClip: clipIn(stroke, scale, area, asIs),
    box: within(box, area),
    cover: allOver(dabsAlong(stroke.points, stroke.brush), { scale, area })
      .dabs,
    dabs: liveDabs(stroke, place),
  }
}

/** A clone or heal drawn as the server draws it, on the GPU (decision 24): over the whole part it reads and changes at once, since it copies from elsewhere. */
function sampledVersion(draw: StrokeVersion['draw']): StrokeVersion {
  return workedOutOnce({
    growth: SurfaceGrowth.WhereItCopiesFrom,
    reach: StrokeReach.Along,
    box: strokeBox,
    source(stroke, scale) {
      const box = strokeBox(stroke, scale)
      return box === undefined
        ? undefined
        : shiftedBox(box, sourceOffset(sampledOf(stroke), scale))
    },
    workArea(stroke, scale, surface) {
      const box = strokeBox(stroke, scale)
      if (box === undefined || intersectBoxes(box, surface) === undefined)
        return undefined
      const area = sampledArea(sampledOf(stroke), scale)
      return area === undefined ? undefined : intersectBoxes(area, surface)
    },
    draw,
  })
}

/** The clone, copying the layer's own pixels at the offset (`clone.ts`). */
export const CLONE_VERSION: StrokeVersion = sampledVersion(
  (stroke, place): CloneDraw | undefined => {
    const drawn = sampledDraw(sampledOf(stroke), place)
    return drawn === undefined
      ? undefined
      : { kind: StrokeDrawKind.Clone, ...drawn }
  },
)

/** The heal, copying like the clone and blending the copy in with no seam (`heal.ts`). */
export const HEAL_VERSION: StrokeVersion = sampledVersion(
  (stroke, place): HealDraw | undefined => {
    const sampled = sampledOf(stroke)
    const drawn = sampledDraw(sampled, place)
    const brushBox = strokeBox(sampled, place.scale)
    if (drawn === undefined || brushBox === undefined) return undefined
    const area = intersectBoxes(
      widenedBox(brushBox, HEAL_MARGIN),
      place.surface,
    )
    if (area === undefined) return undefined
    return {
      kind: StrokeDrawKind.Heal,
      ...drawn,
      area: within(area, place.area),
      step: healSolveStep(area.right - area.left, area.bottom - area.top),
    }
  },
)
