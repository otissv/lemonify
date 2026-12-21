import { nodeKey } from '@/features/render-engine/passes/node-key'
import { kernelPixels } from '@/features/render-engine/pictures/filter-kernels'
import type { SeparableMask } from '@/features/render-engine/pictures/filter-kernels'
import {
  areaName,
  checkArea,
} from '@/features/render-engine/pictures/level-picture'
import type {
  Area,
  DrawnRegion,
  LevelPicture,
} from '@/features/render-engine/pictures/level-picture'
import { Axis, RenderProgram } from '@/features/render-engine/programs'
import { RenderNodeKind } from '@/features/render-engine/render-graph'
import type {
  ImageNode,
  RenderNode,
} from '@/features/render-engine/render-graph'
import { PixelSourceKind } from '@/features/render-engine/renderer'

/** How libvips' sharpen sharpens: the lightness blurred by `mask`, and how far a pixel's lightness stands out from it raised as the options of Sharp's sharpen say. */
export interface Sharpening {
  /** An integer Gaussian mask (gaussmat), its least amplitude 0.1. */
  mask: SeparableMask
  /** How much flat areas are sharpened (m1). */
  flat: number
  /** How much jagged areas are sharpened (m2). */
  jagged: number
  /** Where flat ends and jagged begins, in Lab lightness (x1). */
  threshold: number
  /** The most lightness is raised by (y2). */
  brightest: number
  /** The most lightness is lowered by (y3). */
  darkest: number
}

interface Span {
  start: number
  end: number
}

function spanOf(area: Area, axis: Axis): Span {
  return axis === Axis.Down
    ? { start: area.top, end: area.top + area.height }
    : { start: area.left, end: area.left + area.width }
}

function withSpan(area: Area, axis: Axis, span: Span): Area {
  return axis === Axis.Down
    ? { ...area, top: span.start, height: span.end - span.start }
    : { ...area, left: span.start, width: span.end - span.start }
}

/** A region and the pass that draws it from the regions before it. */
function passOver(
  befores: ReadonlyArray<DrawnRegion>,
  more: ReadonlyArray<RenderNode>,
  program: RenderProgram,
  uniforms: ReadonlyArray<number>,
  area: Area,
): DrawnRegion {
  const inputs = [
    ...befores.map((before) => before.drawn.key),
    ...more.map((node) => node.key),
  ]
  const key = nodeKey(...inputs, program, uniforms.join(','), areaName(area))
  const nodes: RenderNode[] = []
  for (const before of befores) nodes.push(...before.nodes)
  nodes.push(...more, {
    kind: RenderNodeKind.Pass,
    key,
    program,
    inputs,
    uniforms,
    width: area.width,
    height: area.height,
  })
  return { nodes, drawn: { key, width: area.width, height: area.height } }
}

/** The picture's Lab lightness, as libvips' 16-bit LabS keeps it (`RenderProgram.Lightness`), pixel by pixel. */
function lightnessPicture(input: LevelPicture): LevelPicture {
  return {
    size: input.size,
    drawn: input.drawn,
    region(area) {
      checkArea(input.drawn, area)
      return passOver(
        [input.region(area)],
        [],
        RenderProgram.Lightness,
        [],
        area,
      )
    },
  }
}

/** Lightness blurred along a side (`RenderProgram.LightnessBlur`): a region reads the mask's reach either side of it. */
function lightnessBlurPicture(
  input: LevelPicture,
  mask: SeparableMask,
  weights: ImageNode,
  axis: Axis,
): LevelPicture {
  const taps = mask.weights.length
  const reach = Math.floor(taps / 2)
  return {
    size: input.size,
    drawn: input.drawn,
    region(area) {
      checkArea(input.drawn, area)
      const output = spanOf(area, axis)
      const length = axis === Axis.Down ? input.drawn.height : input.drawn.width
      const reads = {
        start: Math.max(0, output.start - reach),
        end: Math.min(length, output.end + reach),
      }
      const uniforms = [
        axis,
        mask.scale,
        taps,
        output.start,
        reads.start,
        length,
      ]
      return passOver(
        [input.region(withSpan(area, axis, reads))],
        [weights],
        RenderProgram.LightnessBlur,
        uniforms,
        area,
      )
    },
  }
}

/**
 * A picture sharpened as Sharp's sharpen with a sigma has libvips do it
 * (`RenderProgram.Sharpen`): premultiplied, in Lab, the lightness raised
 * or lowered by how far it stands out from the lightness blurred by a
 * Gaussian, as `sharpening` says, then made straight again. The same size.
 */
export function sharpenedPicture(
  input: LevelPicture,
  sharpening: Sharpening,
): LevelPicture {
  const { mask } = sharpening
  const weights: ImageNode = {
    kind: RenderNodeKind.Image,
    key: nodeKey(
      'kernel',
      String(mask.weights.length),
      '1',
      mask.weights.join(','),
    ),
    source: {
      kind: PixelSourceKind.Pixels,
      pixels: kernelPixels(mask.weights, mask.weights.length, 1),
    },
  }
  const lightness = lightnessPicture(input)
  const across = lightnessBlurPicture(lightness, mask, weights, Axis.Across)
  const blurred = lightnessBlurPicture(across, mask, weights, Axis.Down)
  const uniforms = [
    sharpening.flat,
    sharpening.jagged,
    sharpening.threshold,
    sharpening.brightest,
    sharpening.darkest,
  ]
  return {
    size: input.size,
    drawn: input.drawn,
    region(area) {
      checkArea(input.drawn, area)
      return passOver(
        [input.region(area), blurred.region(area)],
        [],
        RenderProgram.Sharpen,
        uniforms,
        area,
      )
    },
  }
}
