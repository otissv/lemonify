/**
 * The programs a pass can run. Each engine has its own shader for every one
 * (decision 1); what a program reads and takes is stated once, here.
 *
 * Every texture holds 8-bit RGBA. A program that can read or write colour
 * premultiplied by alpha takes how each side holds it as a uniform, a
 * ColourEncoding, so a run of passes stays premultiplied between them and
 * every pass is kept in whole 8-bit levels, as libvips keeps each step of a
 * Sharp pipeline.
 */
export const RenderProgram = {
  /** A picture as it is. */
  Copy: 'copy',
  /** One colour everywhere, from four uniforms: red, green, blue and alpha, each 0 to 1. */
  Fill: 'fill',
  /** A picture with its alpha premultiplied, as a canvas shows it. Only an engine's present uses it. */
  Present: 'present',
  /** A picture moved between straight and premultiplied colour. Uniforms: the input's encoding, the output's. */
  Convert: 'convert',
  /**
   * A region of a picture resized along one side, as libvips resizes:
   * lanczos3 when it shrinks, Catmull-Rom when it grows, premultiplied, the
   * picture's edge repeated past either end. Uniforms: the Axis, the input
   * length over the output length, the input's encoding, the output's, then
   * the window (see below).
   */
  Resample: 'resample',
  /**
   * A region of a picture shrunk along one side by a whole factor, each
   * output pixel the average of that many, premultiplied; the last ones
   * repeat the picture's edge. Uniforms: the Axis, the factor, the input's
   * encoding, the output's, then the window.
   */
  BoxShrink: 'box-shrink',
  /**
   * A region of a picture turned about the origin, as libvips turns one,
   * sampled bilinearly and premultiplied, see-through past the picture's
   * edges; written straight. Uniforms: the cosine and sine of the angle,
   * where the output's top left pixel is in turned coordinates (left, top),
   * the input's encoding, where the input texture's top left pixel is in the
   * input picture (left, top), and the input picture's size (width, height).
   * A premultiplied input is one a resize left premultiplied in the same
   * Sharp pipeline, which libvips takes as straight and premultiplies again,
   * so its colour comes out divided by alpha twice, as Sharp's does.
   */
  Rotate: 'rotate',
  /**
   * A layer put on a picture as libvips composites one: the picture is input
   * 0, the layer input 1, both straight. Uniforms: where the layer's top left
   * pixel lands (left, top), the opacity it is faded by first (0 to 1), and
   * the blend mode's place in LAYER_BLENDS.
   */
  Composite: 'composite',
  /**
   * The dabs of a paint or eraser stroke, one instance each, drawn over what
   * the output holds as librsvg draws a stroke's SVG (`stroke-svg.ts`): each
   * dab's ellipse covers its pixels as cairo's rasteriser covers them, faded
   * by the brush's falloff for a soft brush, by the flow, and by how much of
   * the pixel is inside the stroke's clip, and is written premultiplied in
   * whole 8-bit levels, as cairo keeps its surface. Each instance: the dab's
   * middle (x, y) and radii (across, down), in the output's pixels.
   * Uniforms: the output's size (width, height), the colour (red, green,
   * blue, 0 to 1), the hardness and the flow (0 to 1), then the clip's four
   * corners (x, y each) in the output's pixels. Drawn with `PassBlend.Over`.
   */
  Dab: 'dab',
  /** A picture in straight 8-bit colour as libvips' composite takes it in: floats, premultiplied. Written to a float texture. */
  StrokeOpen: 'stroke-open',
  /**
   * One stroke's dabs (input 1, premultiplied 8-bit, as `Dab` draws them)
   * put on the picture (input 0, as `StrokeOpen` gives it) as the server
   * composites a stroke's SVG: the dabs faded by the stroke's opacity as
   * cairo paints a group, made straight as libvips loads them, then laid over
   * the picture, or taking it away for the eraser, without rounding.
   * Uniforms: the opacity (0 to 1), and 1 to take away (dest-out) or 0 to lay
   * over. Written to a float texture.
   */
  LayStroke: 'lay-stroke',
  /** A picture as `LayStroke` leaves it, back in straight 8-bit colour as libvips casts its composite. */
  StrokeClose: 'stroke-close',
  /**
   * What a smudge picks up at its first dab (`smudge.ts`): the picture
   * around a point in premultiplied colour, 0 to 255, transparent off the
   * painting. The output is the brush's reach each way and the pixel in the
   * middle. Uniforms: the point (x, y), the reach (across, down), and the
   * part of the input that is the painting (left, top, right, bottom).
   * Written to a float texture.
   */
  SmudgePickUp: 'smudge-pick-up',
  /**
   * One later dab of a smudge: input 0 is the colour carried (as
   * `SmudgePickUp` gives it), input 1 the picture. `SmudgeCarry` writes
   * what the brush carries on after the dab, `SmudgeLay` the picture with
   * the dab laid down, each as `smudge.ts` does, pixel by pixel. Uniforms:
   * the dab's middle (x, y, whole pixels), its radii (across, down), the
   * brush's reach (across, down), the share of the colour kept, the
   * hardness (0 to 1), the clip's four corners (x, y each), and the part of
   * the picture that is the painting (left, top, right, bottom).
   */
  SmudgeCarry: 'smudge-carry',
  SmudgeLay: 'smudge-lay',
} as const

export type RenderProgram = (typeof RenderProgram)[keyof typeof RenderProgram]

export interface ProgramLayout {
  /** How many pictures it reads. */
  inputs: number
  /** How many numbers it takes. */
  uniforms: number
  /** For a program drawn once per instance, how many numbers each instance has. */
  instance?: number
}

/**
 * The window of a one-sided program, the last three of its uniforms: a
 * texture holds a region of a picture, so along the side it works on the
 * program is told where the output's first pixel is in the output picture,
 * where the input texture's first pixel is in the input picture, and the
 * input picture's length, whose edge it repeats. Across the other side the
 * input and output textures start at the same place.
 */
const ONE_SIDED_UNIFORMS = 7

/** The uniforms of one smudge dab, as `SmudgeCarry` and `SmudgeLay` take them. */
const SMUDGE_DAB_UNIFORMS = 20

export const PROGRAM_LAYOUTS: Readonly<Record<RenderProgram, ProgramLayout>> = {
  [RenderProgram.Copy]: { inputs: 1, uniforms: 0 },
  [RenderProgram.Fill]: { inputs: 0, uniforms: 4 },
  [RenderProgram.Present]: { inputs: 1, uniforms: 0 },
  [RenderProgram.Convert]: { inputs: 1, uniforms: 2 },
  [RenderProgram.Resample]: { inputs: 1, uniforms: ONE_SIDED_UNIFORMS },
  [RenderProgram.BoxShrink]: { inputs: 1, uniforms: ONE_SIDED_UNIFORMS },
  [RenderProgram.Rotate]: { inputs: 1, uniforms: 9 },
  [RenderProgram.Composite]: { inputs: 2, uniforms: 4 },
  [RenderProgram.Dab]: { inputs: 0, uniforms: 15, instance: 4 },
  [RenderProgram.StrokeOpen]: { inputs: 1, uniforms: 0 },
  [RenderProgram.LayStroke]: { inputs: 2, uniforms: 2 },
  [RenderProgram.StrokeClose]: { inputs: 1, uniforms: 0 },
  [RenderProgram.SmudgePickUp]: { inputs: 1, uniforms: 8 },
  [RenderProgram.SmudgeCarry]: { inputs: 2, uniforms: SMUDGE_DAB_UNIFORMS },
  [RenderProgram.SmudgeLay]: { inputs: 2, uniforms: SMUDGE_DAB_UNIFORMS },
}

/** The side a one-sided program works along. */
export const Axis = {
  Across: 0,
  Down: 1,
} as const

export type Axis = (typeof Axis)[keyof typeof Axis]

/** How a texture holds its colour. */
export const ColourEncoding = {
  /** Colour as it is, alpha apart: how pictures are uploaded, read back and composited. */
  Straight: 0,
  /** Colour multiplied by alpha, as libvips keeps it between the steps of a resize. */
  Premultiplied: 1,
} as const

export type ColourEncoding =
  (typeof ColourEncoding)[keyof typeof ColourEncoding]
