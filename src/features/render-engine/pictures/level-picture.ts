import type { PictureSize } from '@/features/pipeline/canvas'
import { RenderPlanError } from '@/features/render-engine/render-engine-errors'
import type { RenderNode } from '@/features/render-engine/render-graph'
import type { TextureSize } from '@/features/render-engine/renderer'
import type { PyramidRegion } from '@/lib/images/tile-pyramid'

/** A rectangle of a picture as drawn at a level, in that level's pixels. */
export type Area = PyramidRegion

/** A picture in the render graph: the key of the node that makes it, and its size. */
export interface DrawnPicture extends TextureSize {
  key: string
}

/** What drawing a region of a picture adds to the render graph, and the node that holds the region. */
export interface DrawnRegion {
  nodes: ReadonlyArray<RenderNode>
  drawn: DrawnPicture
}

/**
 * A picture drawn at one level (decision 27 of the browser preview to-do),
 * any region of it on demand, as libvips makes any region of an image: each
 * operation works out the part of its input a region needs and asks for only
 * that. The same area always gives the same keys, so the engine draws a
 * region once and keeps it.
 */
export interface LevelPicture {
  /** The size of what it shows, in full-size pixels. */
  readonly size: PictureSize
  /** Its size at the level it is drawn at. */
  readonly drawn: TextureSize
  /** The nodes that draw `area` of it, which lies inside `drawn`. */
  region(area: Area): DrawnRegion
}

/** The region with each node once, the first time it is named: a key always names the same node. */
function eachNodeOnce({ nodes, drawn }: DrawnRegion): DrawnRegion {
  const byKey = new Map<string, RenderNode>()
  for (const node of nodes) if (!byKey.has(node.key)) byKey.set(node.key, node)
  return { nodes: [...byKey.values()], drawn }
}

/**
 * The picture, each region of it worked out once however many times it is
 * read. A blended, masked or clipped step reads the picture before it both
 * as it was and through the step, so without this each such step would
 * double the work of all the steps before it.
 */
export function sharedPicture(picture: LevelPicture): LevelPicture {
  const regions = new Map<string, DrawnRegion>()
  return {
    size: picture.size,
    drawn: picture.drawn,
    region(area) {
      const name = areaName(area)
      const known = regions.get(name)
      if (known !== undefined) return known
      const region = eachNodeOnce(picture.region(area))
      regions.set(name, region)
      return region
    },
  }
}

/** A picture that can be drawn at any level: an image's tile pyramid, a blank canvas, or a picture of its own. */
export interface LeveledPicture {
  readonly size: PictureSize
  at(level: number): LevelPicture
}

/** How much smaller than full size a level is: half at each. */
export function levelScale(level: number): number {
  return 2 ** -level
}

/** A picture's size at a level: halved at each, rounding up, as its tile pyramid's levels are. */
export function levelSize(size: TextureSize, level: number): TextureSize {
  const divisor = 2 ** level
  return {
    width: Math.ceil(size.width / divisor),
    height: Math.ceil(size.height / divisor),
  }
}

export function wholeArea(size: TextureSize): Area {
  return { left: 0, top: 0, width: size.width, height: size.height }
}

/** Where two areas overlap; undefined when they do not, or only touch. */
export function intersectAreas(a: Area, b: Area): Area | undefined {
  const left = Math.max(a.left, b.left)
  const top = Math.max(a.top, b.top)
  const right = Math.min(a.left + a.width, b.left + b.width)
  const bottom = Math.min(a.top + a.height, b.top + b.height)
  if (right <= left || bottom <= top) return undefined
  return { left, top, width: right - left, height: bottom - top }
}

export function moveArea(area: Area, by: { left: number; top: number }): Area {
  return { ...area, left: area.left + by.left, top: area.top + by.top }
}

/** An area in a node key. */
export function areaName(area: Area): string {
  return `${area.left},${area.top},${area.width}x${area.height}`
}

/** Refuses an area that is not whole pixels inside a picture of this size, which no plan asks for. */
export function checkArea(size: TextureSize, area: Area): void {
  const whole = [area.left, area.top, area.width, area.height].every(
    Number.isInteger,
  )
  const inside =
    area.left >= 0 &&
    area.top >= 0 &&
    area.width > 0 &&
    area.height > 0 &&
    area.left + area.width <= size.width &&
    area.top + area.height <= size.height
  if (!whole || !inside) {
    throw new RenderPlanError(
      `The area ${areaName(area)} is not inside a picture of ${size.width}x${size.height}.`,
    )
  }
}
