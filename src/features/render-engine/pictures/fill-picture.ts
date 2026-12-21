import type { Canvas } from '@/features/pipeline/canvas'
import { parseBackground } from '@/features/pipeline/canvas'
import { nodeKey } from '@/features/render-engine/passes/node-key'
import {
  checkArea,
  levelSize,
} from '@/features/render-engine/pictures/level-picture'
import type {
  DrawnRegion,
  LeveledPicture,
} from '@/features/render-engine/pictures/level-picture'
import { RenderProgram } from '@/features/render-engine/programs'
import { RenderNodeKind } from '@/features/render-engine/render-graph'
import type { TextureSize } from '@/features/render-engine/renderer'

const COLOUR_CHANNEL_MAX = 255

/** A colour as the engine's programs take it: red, green, blue and alpha, each 0 to 1, straight. */
export type FillColour = readonly [number, number, number, number]

/** No colour at all. */
export const SEE_THROUGH: FillColour = [0, 0, 0, 0]

/** One colour over a region, named by its size and colour alone, since it is the same picture wherever it is. */
export function filledRegion(
  size: TextureSize,
  colour: FillColour,
): DrawnRegion {
  const key = nodeKey(
    RenderProgram.Fill,
    colour.join(','),
    `${size.width}x${size.height}`,
  )
  return {
    nodes: [
      {
        kind: RenderNodeKind.Pass,
        key,
        program: RenderProgram.Fill,
        inputs: [],
        uniforms: [...colour],
        width: size.width,
        height: size.height,
      },
    ],
    drawn: { key, width: size.width, height: size.height },
  }
}

/** A see-through region, for what lies past a picture's edges. */
export function clearRegion(size: TextureSize): DrawnRegion {
  return filledRegion(size, SEE_THROUGH)
}

/** A blank canvas, filled with its background at any level. */
export function canvasPicture(canvas: Canvas): LeveledPicture {
  const { r, g, b, alpha } = parseBackground(canvas.background)
  const colour: FillColour = [
    r / COLOUR_CHANNEL_MAX,
    g / COLOUR_CHANNEL_MAX,
    b / COLOUR_CHANNEL_MAX,
    alpha,
  ]
  const size = { width: canvas.width, height: canvas.height }
  return {
    size,
    at(level) {
      const drawn = levelSize(size, level)
      return {
        size,
        drawn,
        region(area) {
          checkArea(drawn, area)
          return filledRegion(area, colour)
        },
      }
    },
  }
}
