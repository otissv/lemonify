/**
 * The programs a pass can run. Each engine has its own shader for every one
 * (decision 1); what a program reads and takes is stated once, here.
 *
 * Every texture holds 8-bit RGBA, unless the program's layout says it writes
 * floats. A program that can read or write colour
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
  /** A picture with its alpha premultiplied, as a canvas shows it, its top left corner at the output's pixel given by two uniforms (x, y, in the output's own pixels). Only an engine's present uses it. */
  Present: 'present',
  /** A picture moved between straight and premultiplied colour. Uniforms: the input's encoding, the output's. */
  Convert: 'convert',
  /**
   * A region of a picture shrunk along one side, as libvips' reduce shrinks
   * one with lanczos3, premultiplied, the picture's edge repeated past
   * either end. Its second input is the region's lanczos mask
   * (`lanczosMask`), the whole-number weights of each output pixel, worked
   * out in doubles as libvips works them out. Uniforms: the Axis, the input
   * length over the output length, the input's encoding, the output's and
   * the window (see below).
   */
  Resample: 'resample',
  /**
   * A region of a picture enlarged as libvips' resize enlarges one, with its
   * affine and bicubic interpolator, in one pass over both sides: each
   * output pixel samples the input at its place times the factor less half
   * a pixel, quantised to 1/64 of a pixel; Catmull-Rom weights cut down to
   * whole numbers out of 4096; each of the four rows summed and rounded to a
   * whole level, then the column, premultiplied, the picture's edge repeated
   * past it. Uniforms: the factor across and down (input length over output
   * length, 1 for a side that keeps its length), the input's encoding, the
   * output's, where the output's top left pixel is in the output picture
   * (left, top), where the input texture's top left pixel is in the input
   * picture (left, top), and the input picture's size (width, height).
   */
  Enlarge: 'enlarge',
  /**
   * A region of a picture shrunk along one side by a whole factor, each
   * output pixel the average of that many, premultiplied; the last ones
   * repeat the picture's edge. Uniforms: the Axis, the factor, the input's
   * encoding, the output's, then the window.
   */
  BoxShrink: 'box-shrink',
  /**
   * A region of a picture turned about the origin, as libvips turns one,
   * sampled bilinearly and premultiplied, the background colour past the
   * picture's edges; written straight. Uniforms: the cosine and sine of the
   * angle, where the output's top left pixel is in turned coordinates (left,
   * top), the input's encoding, where the input texture's top left pixel is
   * in the input picture (left, top), the input picture's size (width,
   * height), and the background (red, green, blue, alpha, 0 to 1), which
   * libvips takes as premultiplied, so a see-through one comes out divided by
   * its alpha, as Sharp's does.
   * A premultiplied input is one a resize left premultiplied in the same
   * Sharp pipeline, which libvips takes as straight and premultiplies again,
   * so its colour comes out divided by alpha twice, as Sharp's does.
   */
  Rotate: 'rotate',
  /**
   * A region of a picture moved whole pixels at a time, as libvips' rot,
   * flip, extract_area and embed move them: turned by quarter turns
   * clockwise, then flipped top to bottom, then flopped left to right, and
   * placed in the output, extended past its edges as `ExtendMode` says.
   * Straight colour in and out. Uniforms: where the output's top left pixel
   * is in the output picture (left, top), where the moved picture's top left
   * pixel lands in the output picture (left, top), the input picture's size
   * (width, height), where the input texture's top left pixel is in the input
   * picture (left, top), the quarter turns (0 to 3), 1 to flip, 1 to flop,
   * the `ExtendMode`, and the background (red, green, blue, alpha, 0 to 1).
   */
  Move: 'move',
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
  /**
   * A clone sampling the picture as it was before the stroke
   * (`clone.ts`): input 0 is the picture, input 1 the stroke's dabs as
   * `Dab` draws them in white. Each pixel moves toward the pixel at the
   * offset, premultiplied, by how much the dabs, faded by the opacity as
   * `LayStroke` fades them, cover it; transparent past the picture's
   * edge. Uniforms: the opacity (0 to 1), the offset (x, y, whole pixels).
   */
  CloneMix: 'clone-mix',
  /**
   * One dab of a clone sampling the picture as the stroke paints it
   * (`cloneLive` in `clone.ts`): input 0 is the picture, input 1 how much
   * the dabs before have covered each pixel, in whole 8-bit levels in red
   * (as `CloneLiveCover` keeps it). `CloneLiveLay` writes the picture with
   * the dab copied on, in whole 8-bit levels; `CloneLiveCover` writes the
   * coverage after the dab, rounded to a whole level, from input 0 alone. Uniforms: the dab's middle (x, y) and radii (across,
   * down), the hardness, flow and opacity (0 to 1), the offset (x, y, whole
   * pixels) and the clip's four corners (x, y each).
   */
  CloneLiveLay: 'clone-live-lay',
  CloneLiveCover: 'clone-live-cover',
  /**
   * The first level of a heal's solve (`heal.ts`), over its area: input 0
   * is the picture, input 1 the picture it copies from, input 2 the dabs as
   * `CloneMix` reads them. Where the dabs do not cover, the picture less
   * its source at the offset, premultiplied, 0 to 255, is known. Each output
   * pixel stands for a block of step by step pixels of the area: the average
   * of the known differences in it, known by the share of it that is.
   * Uniforms: 0 to write that average (0 where none is known) or 1 to write
   * the share known (in red), the opacity, the offset (x, y), where the
   * area's top left pixel is in the picture (left, top), the step, and the
   * area's size (width, height).
   */
  HealSeed: 'heal-seed',
  /** The next coarser level of a heal's solve (`solveMembrane`): input 0 the values, input 1 how much of each is known. Uniforms: 0 to write the average of each 2 by 2 block's known values, 1 to write a quarter of what is known of the block, in red. */
  HealPull: 'heal-pull',
  /** A level's first answer: its known values, its unknown parts from the coarser answer (input 2) at the pixel above. Inputs 0 and 1 are the level's values and what is known. */
  HealPush: 'heal-push',
  /** One pass of the solve: each pixel's unknown part the mean of its four neighbours in the answer (input 2), a pixel past the edge counting as itself. Inputs 0 and 1 as for `HealPush`. */
  HealRelax: 'heal-relax',
  /**
   * A heal laid on the picture: input 0 is the picture, input 1 the picture
   * it copies from, input 2 how much a live clone covered (read only when
   * sampling live), input 3 the dabs, input 4 the solve's answer over the
   * area. Under the dabs, the copy with the answer added, held to a colour,
   * laid by how much the dabs cover; written in whole 8-bit levels.
   * The answer is read bilinearly from its grid of step by step blocks.
   * Uniforms: the opacity, the offset (x, y), the area's top left pixel in
   * the picture (left, top), 1 when sampling live, so the copy is the live
   * clone where it covered, or 0, and the step.
   */
  HealFinish: 'heal-finish',
  /**
   * A stroke made under a selection put on the picture as `paint-renderer.ts`
   * puts it (painting decision 41): input 0 is the picture before the
   * stroke, input 1 the picture with the stroke drawn, input 2 how much the
   * selection covers each pixel in red. Where it covers wholly, the stroke's
   * pixel as it is; elsewhere the two mixed, premultiplied, by how much it
   * covers, written in whole 8-bit levels. No uniforms.
   */
  SelectionMix: 'selection-mix',
  /**
   * Steps clipped to a base put on the picture as `clippedResult` in
   * `step-mask.ts` mixes them (masks decision 14): input 0 is the picture
   * with the base drawn, input 1 the picture the clipped steps made from it,
   * input 2 the base drawn alone on a clear picture. Where the base alone is
   * opaque, the clipped pixel as it is; elsewhere the two mixed,
   * premultiplied, by the base's alpha, written in whole 8-bit levels. No
   * uniforms.
   */
  ClipMix: 'clip-mix',
  /**
   * A Sharp colour step pixel by pixel, as libvips computes it on 8-bit
   * sRGB (`ColourOperation`): straight colour in and out. Uniforms: the
   * operation, then its numbers (see `ColourOperation`).
   */
  Colour: 'colour',
  /**
   * Each colour of a picture looked up in a LUT, as `applyLut` looks it up:
   * input 0 is the picture, input 1 the LUT's values, one a pixel, row by
   * row, each the bytes of its 32-bit float, lowest first. A 3D LUT is read
   * by tetrahedral interpolation, a 1D one as a curve for each channel;
   * alpha is kept. Uniforms: the LUT's dimension (1 or 3) and size, 1 for
   * one that expects linear light, then its domain's minimum (red, green,
   * blue) and maximum.
   */
  Lut: 'lut',
  /**
   * A step of a LUT's recipe pixel by pixel (`colourChange`): `Colour` in
   * floating point, its input 8-bit or float, with nothing rounded or held
   * to 0 to 1, and alpha kept. Uniforms: the operation, any but `Opacity`,
   * then its numbers (see `ColourOperation`). Written to a float texture.
   */
  RecipeColour: 'recipe-colour',
  /** `Lut` in floating point (`lookUpColour`): what the LUT gives is neither rounded nor held to 0 to 1. Inputs and uniforms as for `Lut`. Written to a float texture. */
  RecipeLut: 'recipe-lut',
  /** A recipe step's result (input 1) mixed over the colour before it (input 0), as `blendOver` mixes them, keeping the alpha of input 0. Uniforms: the opacity (0 to 1), and the blend mode's place in LAYER_BLENDS. Written to a float texture. */
  RecipeBlend: 'recipe-blend',
  /** What a recipe's last step gave, held to 0 to 1 and rounded to the nearest whole 8-bit level. No uniforms. */
  RecipeClose: 'recipe-close',
  /**
   * A region of a picture convolved as libvips' float conv convolves one
   * (Sharp's convolve, mild blur and mild sharpen, and a float Gaussian
   * blur): straight colour in, premultiplied in whole levels, each sum of
   * 32-bit float weights over the region the kernel covers divided by the
   * scale with the offset added, the picture's edge repeated past it, then
   * made straight with 32-bit floats and cut down to whole levels. Input 1
   * is the kernel (`kernelPixels`). A separable kernel is one row run
   * across, each sum kept as a float, then down. Uniforms: the kernel's
   * width and height (a separable one's width both ways), the scale, the
   * offset, whether it is separable (1) or not (0), where the output's top
   * left pixel is in the output picture (left, top), where the input
   * texture's is in the input picture (left, top), and the input picture's
   * size (width, height).
   */
  Convolve: 'convolve',
  /**
   * A region of a picture convolved along one side as libvips' vector path
   * convolves an 8-bit one with a fixed-point mask (Sharp's Gaussian blur):
   * each sum of whole weights times whole levels, rounded at the shift,
   * held to 8 bits, premultiplied, the picture's edge repeated past either
   * end. Input 1 is the mask (`kernelPixels`). Uniforms: the Axis, the
   * shift, the input's encoding, the output's, the window (see below), and
   * how many weights the mask has.
   */
  FixedConvolve: 'fixed-convolve',
  /**
   * A picture's Lab lightness as libvips' 16-bit LabS keeps it, from straight
   * colour premultiplied in whole levels: L times 327.67, cut down to a whole
   * number, held in the first two bytes, high then low. No uniforms.
   */
  Lightness: 'lightness',
  /**
   * Lightness (as `Lightness` holds it) blurred along one side as libvips'
   * integer convolution blurs a 16-bit picture: each sum of whole weights
   * times lightness divided by the scale and cut down to a whole number,
   * the picture's edge repeated past either end. Input 1 is the mask
   * (`kernelPixels`). Uniforms: the Axis, the scale, how many weights the
   * mask has, where the output's first pixel is in the output picture,
   * where the input texture's is in the input picture, and the input
   * picture's length.
   */
  LightnessBlur: 'lightness-blur',
  /**
   * A region of a picture sharpened as libvips' sharpen sharpens one: input
   * 0 the picture, straight; input 1 its blurred lightness, the same region.
   * Premultiplied in whole levels and taken to LabS, each lightness raised
   * by the sharpening of how far it stands out from the blurred one, then
   * back to 8-bit sRGB and made straight. Uniforms: Sharp's m1, m2, x1, y2
   * and y3 (`Sharpening`).
   */
  Sharpen: 'sharpen',
} as const

export type RenderProgram = (typeof RenderProgram)[keyof typeof RenderProgram]

export interface ProgramLayout {
  /** How many pictures it reads. */
  inputs: number
  /** How many numbers it takes. */
  uniforms: number
  /** For a program drawn once per instance, how many numbers each instance has. */
  instance?: number
  /** Whether it is written to a float texture, as its description says, rather than an 8-bit one. */
  float?: true
  /** Whether it is drawn over what its output holds (`PassBlend.Over`), rather than in its place. */
  over?: true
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

/** The operation and up to nine numbers, as `Colour` takes them. */
export const COLOUR_UNIFORMS = 10

/** The uniforms of one smudge dab, as `SmudgeCarry` and `SmudgeLay` take them. */
const SMUDGE_DAB_UNIFORMS = 20

/** The uniforms of one live clone dab, as `CloneLiveLay` and `CloneLiveCover` take them. */
export const CLONE_DAB_UNIFORMS = 17

export const PROGRAM_LAYOUTS: Readonly<Record<RenderProgram, ProgramLayout>> = {
  [RenderProgram.Copy]: { inputs: 1, uniforms: 0 },
  [RenderProgram.Fill]: { inputs: 0, uniforms: 4 },
  [RenderProgram.Present]: { inputs: 1, uniforms: 2 },
  [RenderProgram.Convert]: { inputs: 1, uniforms: 2 },
  [RenderProgram.Resample]: { inputs: 2, uniforms: ONE_SIDED_UNIFORMS },
  [RenderProgram.BoxShrink]: { inputs: 1, uniforms: ONE_SIDED_UNIFORMS },
  [RenderProgram.Enlarge]: { inputs: 1, uniforms: 10 },
  [RenderProgram.Rotate]: { inputs: 1, uniforms: 13 },
  [RenderProgram.Move]: { inputs: 1, uniforms: 16 },
  [RenderProgram.Composite]: { inputs: 2, uniforms: 4 },
  [RenderProgram.Dab]: { inputs: 0, uniforms: 15, instance: 4, over: true },
  [RenderProgram.StrokeOpen]: { inputs: 1, uniforms: 0, float: true },
  [RenderProgram.LayStroke]: { inputs: 2, uniforms: 2, float: true },
  [RenderProgram.StrokeClose]: { inputs: 1, uniforms: 0 },
  [RenderProgram.SmudgePickUp]: { inputs: 1, uniforms: 8, float: true },
  [RenderProgram.SmudgeCarry]: {
    inputs: 2,
    uniforms: SMUDGE_DAB_UNIFORMS,
    float: true,
  },
  [RenderProgram.SmudgeLay]: { inputs: 2, uniforms: SMUDGE_DAB_UNIFORMS },
  [RenderProgram.CloneMix]: { inputs: 2, uniforms: 3 },
  [RenderProgram.CloneLiveLay]: { inputs: 2, uniforms: CLONE_DAB_UNIFORMS },
  [RenderProgram.CloneLiveCover]: { inputs: 1, uniforms: CLONE_DAB_UNIFORMS },
  [RenderProgram.HealSeed]: { inputs: 3, uniforms: 9, float: true },
  [RenderProgram.HealPull]: { inputs: 2, uniforms: 1, float: true },
  [RenderProgram.HealPush]: { inputs: 3, uniforms: 0, float: true },
  [RenderProgram.HealRelax]: { inputs: 3, uniforms: 0, float: true },
  [RenderProgram.HealFinish]: { inputs: 5, uniforms: 7 },
  [RenderProgram.SelectionMix]: { inputs: 3, uniforms: 0 },
  [RenderProgram.ClipMix]: { inputs: 3, uniforms: 0 },
  [RenderProgram.Colour]: { inputs: 1, uniforms: COLOUR_UNIFORMS },
  [RenderProgram.Lut]: { inputs: 2, uniforms: 9 },
  [RenderProgram.RecipeColour]: {
    inputs: 1,
    uniforms: COLOUR_UNIFORMS,
    float: true,
  },
  [RenderProgram.RecipeLut]: { inputs: 2, uniforms: 9, float: true },
  [RenderProgram.RecipeBlend]: { inputs: 2, uniforms: 2, float: true },
  [RenderProgram.RecipeClose]: { inputs: 1, uniforms: 0 },
  [RenderProgram.Convolve]: { inputs: 2, uniforms: 11 },
  [RenderProgram.FixedConvolve]: {
    inputs: 2,
    uniforms: ONE_SIDED_UNIFORMS + 1,
  },
  [RenderProgram.Lightness]: { inputs: 1, uniforms: 0 },
  [RenderProgram.LightnessBlur]: { inputs: 2, uniforms: 6 },
  [RenderProgram.Sharpen]: { inputs: 2, uniforms: 5 },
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

/**
 * The operations `Colour` runs, each as libvips runs the Sharp step on 8-bit
 * sRGB, and the numbers each takes after it.
 */
export const ColourOperation = {
  /** The colour inverted; alpha kept. */
  Negate: 0,
  /** Each colour channel times a, plus b, then truncated. Numbers: a for red, green and blue, then b for each. */
  Linear: 1,
  /** The colour times a 3 by 3 matrix, then truncated. Numbers: the matrix, row by row. */
  Recomb: 2,
  /** Each channel, alpha too, 255 when at least the threshold, else 0; with greyscale, the colour's grey is compared. Numbers: the threshold, 1 for greyscale. */
  Threshold: 3,
  /** The colour as its grey (libvips' B_W). */
  Greyscale: 4,
  /** Darkened by gamma then brightened by gamma out, each truncated. Numbers: gamma, gamma out. */
  Gamma: 5,
  /** The grey mapped to a tinted colour in Lab, mixed with the colour by the tint's strength. Numbers: the tint's a and b, the strength (0 to 1). */
  Tint: 6,
  /** Brightness and lightness on L, saturation on C and hue added to h, in LCh. Numbers: brightness, saturation, hue (degrees), lightness. */
  Modulate: 7,
  /** Alpha times the factor, rounded. Numbers: the factor (0 to 1). */
  Opacity: 8,
} as const

export type ColourOperation =
  (typeof ColourOperation)[keyof typeof ColourOperation]

/** What a moved picture shows past its edges, as libvips' `VipsExtend` and Sharp's `extendWith`. */
export const ExtendMode = {
  /** The background colour. */
  Background: 0,
  /** The edge pixel, repeated. */
  Copy: 1,
  /** The picture again, tiled. */
  Repeat: 2,
  /** The picture mirrored, its edge pixel twice. */
  Mirror: 3,
} as const

export type ExtendMode = (typeof ExtendMode)[keyof typeof ExtendMode]
