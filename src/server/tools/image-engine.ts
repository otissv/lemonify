import { readFile } from 'node:fs/promises'
import { decodeLut } from '@/features/luts/lut'
import { applyLut } from '@/features/luts/lut-lookup'
import type { RecipeStep } from '@/features/luts/recipe'
import type { PlanLut, PlanRecipe } from '@/features/pipeline/plan/plan-steps'
import { randomUUID } from 'node:crypto'
import { rename, rm, writeFile } from 'node:fs/promises'
import path from 'node:path'

import sharp from 'sharp'
import type { FormatEnum, Sharp } from 'sharp'

import { ExportFormat } from '@/features/export/export-settings'
import type { ExportSettings } from '@/features/export/export-settings'
import { parseBackground } from '@/features/pipeline/canvas'
import type { StepBlend } from '@/features/pipeline/step-blend'
import { THUMBNAIL_MAX_SIZE } from '@/features/pipeline/step-thumbnails'
import { applySharpOpsBlended } from '@/lib/images/sharp/blend-tint'
import { toRgba } from '@/lib/images/sharp/pixel-ops'
import {
  applySharpOps,
  isOutputOp,
  sharpOpSchema,
} from '@/lib/images/sharp/ops'
import type { SharpOp } from '@/lib/images/sharp/ops'
import { OUTPUT_OPTION_SCHEMAS } from '@/lib/images/sharp/output-options'

import {
  blendPictures,
  compositeImage,
  compositeLayer,
} from './layer-compositor.ts'
import type { RawImage } from './layer-compositor.ts'
import { maskedPicture } from './mask-layer.ts'
import { clippedResult, layerImageSize, maskedResult } from './step-mask.ts'
import type { PaintCheckpoints } from './paint-renderer.ts'
import type {
  PlanBase,
  PlanEngineStep,
  PlanClipped,
  PlanMasked,
  PlanPicture,
} from '@/features/pipeline/plan/plan-steps'
import { pyramidBytes } from '@/lib/images/tile-pyramid'
import { writePyramid } from './pyramid-file.ts'
import { altTextXmp } from './alt-text-xmp.ts'
import { RenderError, plainReason } from './render-error.ts'
import { CHANNELS } from './raw-pixels.ts'
import { depthBlurred } from './depth-blur.ts'
import { drawRecipe } from './recipe-baker.ts'
import { readRecipeStep } from './recipe-reader.ts'
import { subjectCrop } from './subject-resize.ts'

export type { EngineLayer } from './layer-compositor.ts'

/** The plan's picture of its own, with its images resolved to files. */
export type EngineEmbeddedDocument = PlanPicture

/** What a picture starts from: an image file, or a blank canvas. */
export type EngineBase = PlanBase

/** One thing the engine does to the picture: a Sharp step, a layer placed over it, a picture placed over it, or the picture scaled. */
export type EngineStep = PlanEngineStep

const WHITE = '#ffffff'

/** The longest side of a server preview, which the canvas shows when no browser engine starts (decision 13 of the browser preview to-do). */
export const PREVIEW_MAX_SIZE = 2560
/** Workflow diagram node: ~176 px content width at 2× (see `step-node.tsx`). */
export const WORKFLOW_NODE_THUMBNAIL_MAX_SIZE = 384
/**
 * Every picture made for the screen is a lossless WebP with every pixel
 * exact, even the colour of a fully transparent one, so it shows what was
 * drawn and the browser engines start from the same pixels as Sharp
 * (decisions 4 and 23 of the browser preview to-do).
 */
const SCREEN_WEBP = { lossless: true, exact: true } as const

export enum EngineTargetKind {
  Preview = 'preview',
  Thumbnail = 'thumbnail',
  WorkflowNode = 'workflow-node',
  /** A lossless PNG that another step reads next. */
  Intermediate = 'intermediate',
  /** The picture at full size as a tile pyramid, as the browser engines draw from it (decision 27 of the browser preview to-do). */
  Tiles = 'tiles',
  Export = 'export',
}

export type EngineTarget =
  | { kind: EngineTargetKind.Preview }
  | { kind: EngineTargetKind.Thumbnail }
  | { kind: EngineTargetKind.WorkflowNode }
  | { kind: EngineTargetKind.Intermediate }
  | { kind: EngineTargetKind.Tiles }
  | {
      kind: EngineTargetKind.Export
      settings: ExportSettings
      /** Shrink or grow to this width, keeping the proportions. */
      width?: number
      /** The picture's caption, written into the file as its alt text (AI tools decision 90). */
      altText?: string
    }

export interface EngineRequest {
  /** What the steps start from. */
  input: EngineBase
  /** Sharp steps and layers, in order, with every image they use already resolved to a path. */
  steps: ReadonlyArray<EngineStep>
  target: EngineTarget
  /** Exactly where to write the image. */
  output: string
  /** The image whose format an export "same as original" keeps; a PNG when there is none or its format cannot be written. */
  originalFrom?: string
}

export interface EngineOutput {
  width: number
  height: number
  /** The size of the picture the steps made, before a preview or thumbnail shrank it; the same as `width` and `height` when nothing shrank it. */
  pictureWidth: number
  pictureHeight: number
  bytes: number
  /** The format Sharp actually wrote, such as `webp` or `jpeg`. */
  format: string
}

/** Applies Sharp steps to an image and writes the result. One implementation exists; tests use fakes. */
export interface ImageEngine {
  render(request: EngineRequest): Promise<EngineOutput>
  /** Writes the image at `input` as the browser engines read it: upright, in sRGB with its transparency, at full size as a tile pyramid. */
  previewCopy(input: string, output: string): Promise<EngineOutput>
}

function describeIssues(
  issues: ReadonlyArray<{ path: PropertyKey[]; message: string }>,
): string {
  const parts: Array<string> = []
  for (const issue of issues) {
    const field = issue.path.map(String).join('.')
    parts.push(field ? `${field}: ${issue.message}` : issue.message)
  }
  return parts.join('; ')
}

/** The format's options, checked against the image CLI's own schema for it. */
export function exportFormatOptions(
  settings: ExportSettings,
): Record<string, unknown> {
  if (settings.format === ExportFormat.Original) return {}
  const parsed = OUTPUT_OPTION_SCHEMAS[settings.format].safeParse(
    settings.options,
  )
  if (parsed.success) return parsed.data
  throw new RenderError(
    `The export options are not valid: ${describeIssues(parsed.error.issues)}`,
  )
}

function fitInside(image: Sharp, size: number): Sharp {
  return image.resize({
    width: size,
    height: size,
    fit: 'inside',
    withoutEnlargement: true,
  })
}

function encodeExport(
  image: Sharp,
  target: Extract<EngineTarget, { kind: EngineTargetKind.Export }>,
  original: OriginalFormat,
): Sharp {
  const { settings, width, altText } = target
  let next = settings.keepMetadata ? image.keepMetadata() : image
  if (altText !== undefined) next = next.withXmp(altTextXmp(altText))
  if (width !== undefined) next = next.resize({ width })
  if (settings.format === ExportFormat.Original) {
    const kept = next.toFormat(original.format, original.options)
    return original.format === ExportFormat.Jpeg
      ? kept.flatten({ background: WHITE })
      : kept
  }
  const converted = next.toFormat(
    settings.format,
    exportFormatOptions(settings),
  )
  return settings.format === ExportFormat.Jpeg
    ? converted.flatten({ background: WHITE })
    : converted
}

/** A target written as an encoded image, not as tiles. */
type EncodedTarget = Exclude<EngineTarget, { kind: EngineTargetKind.Tiles }>

function encode(
  image: Sharp,
  target: EncodedTarget,
  original: OriginalFormat,
): Sharp {
  switch (target.kind) {
    case EngineTargetKind.Preview:
      return fitInside(image, PREVIEW_MAX_SIZE).webp(SCREEN_WEBP)
    case EngineTargetKind.Thumbnail:
      return fitInside(image, THUMBNAIL_MAX_SIZE).webp(SCREEN_WEBP)
    case EngineTargetKind.WorkflowNode:
      return fitInside(image, WORKFLOW_NODE_THUMBNAIL_MAX_SIZE).webp(
        SCREEN_WEBP,
      )
    case EngineTargetKind.Intermediate:
      return image.png()
    case EngineTargetKind.Export:
      return encodeExport(image, target, original)
  }
}

const FALLBACK_FORMAT = 'png'

/** The picture a render starts from. */
function baseImage(base: EngineBase): Sharp {
  if (base.kind === 'file') return sharp(base.path).autoOrient()
  const { width, height, background } = base.canvas
  const colour = parseBackground(background)
  return sharp({
    create: {
      width,
      height,
      channels: colour.alpha === 1 ? OPAQUE_CHANNELS : CHANNELS,
      background: colour,
    },
  })
}

/** The format "same as original" writes, with what it needs to write that file the same way. */
type OriginalFormat = {
  format: keyof FormatEnum
  options: Record<string, unknown>
}

const FALLBACK_ORIGINAL: OriginalFormat = {
  format: FALLBACK_FORMAT,
  options: {},
}

function isWritableFormat(format: string): format is keyof FormatEnum {
  return sharp.format[format as keyof FormatEnum]?.output.buffer === true
}

/**
 * The format of the image an export follows, when Sharp can write it, else
 * PNG. Sharp reads AVIF and HEIC both as `heif` and tells them apart by the
 * compression, which it must be given back to write the same kind of file.
 */
async function originalFormat(
  from: string | undefined,
): Promise<OriginalFormat> {
  if (from === undefined) return FALLBACK_ORIGINAL
  const { format, compression } = await sharp(from).metadata()
  if (format === undefined || !isWritableFormat(format)) {
    return FALLBACK_ORIGINAL
  }
  if (format === 'heif') return { format, options: { compression } }
  return { format, options: {} }
}

async function pixelsOf(image: Sharp): Promise<RawImage> {
  const { data, width, height } = await toRgba(image)
  return { data, width, height }
}

const OPAQUE_CHANNELS = 3
const OPAQUE_ALPHA = 255

function isOpaque(image: RawImage): boolean {
  for (let index = CHANNELS - 1; index < image.data.length; index += CHANNELS) {
    if (image.data[index] !== OPAQUE_ALPHA) return false
  }
  return true
}

/**
 * The picture made from RGBA pixels, without its alpha when every pixel is
 * opaque. The steps after it then see what an opaque image file gives them:
 * a step that adds an alpha (ensure alpha, join channel) takes effect, and one
 * that works on every band (convolve, bandbool) leaves the alpha alone.
 */
function fromPixels(image: RawImage): Sharp {
  const { width, height } = image
  if (!isOpaque(image)) {
    return sharp(image.data, { raw: { width, height, channels: CHANNELS } })
  }
  return sharp(withoutAlpha(image.data), {
    raw: { width, height, channels: OPAQUE_CHANNELS },
  })
}

/** The colour bytes of RGBA pixels. Sharp's own `removeAlpha` runs after the other operations, so the steps would still see the alpha. */
function withoutAlpha(rgba: Buffer): Buffer {
  const rgb = Buffer.alloc((rgba.length / CHANNELS) * OPAQUE_CHANNELS)
  let to = 0
  for (let from = 0; from < rgba.length; from += CHANNELS) {
    rgba.copy(rgb, to, from, from + OPAQUE_CHANNELS)
    to += OPAQUE_CHANNELS
  }
  return rgb
}

/**
 * The picture with one Sharp step applied on its own, to the picture's
 * pixels, so steps act in the order they are listed (decision 30 of the
 * browser preview to-do): one Sharp pipeline runs its operations in an order
 * of its own and keeps one of each. With a blend, its result goes over the
 * picture as it was.
 */
async function sharpStep(
  image: Sharp,
  op: SharpOp,
  blend: StepBlend | undefined,
): Promise<Sharp> {
  const before = await pixelsOf(image)
  const after = await applySharpOpsBlended(fromPixels(before), [op], 'pixels')
  if (blend === undefined) return after
  return fromPixels(await blendPictures(before, await pixelsOf(after), blend))
}

/** The picture looked up in the step's LUT, blended over the picture as it was. */
async function lutStep(before: RawImage, step: PlanLut): Promise<RawImage> {
  const lut = decodeLut(await readFile(step.lut))
  const data = applyLut(before.data, lut, step.input)
  const after = { ...before, data: Buffer.from(data.buffer) }
  return step.blend === undefined
    ? after
    : blendPictures(before, after, step.blend)
}

/** The picture with a recipe's steps run on it in floating point, rounded once at the end. */
async function recipeStep(
  before: RawImage,
  step: PlanRecipe,
): Promise<RawImage> {
  const steps: RecipeStep[] = []
  for (const planned of step.steps) {
    const read = await readRecipeStep(planned)
    if (read === undefined) {
      throw new RenderError('A step of the recipe cannot be used.')
    }
    steps.push(read)
  }
  return drawRecipe(before, steps)
}

/** The picture scaled by `factor`, keeping its proportions, as the stand-in of an AI step that changes the size. */
async function scaled(image: Sharp, factor: number): Promise<Sharp> {
  const pixels = await pixelsOf(image)
  return fromPixels(pixels).resize({
    width: Math.max(1, Math.round(pixels.width * factor)),
    height: Math.max(1, Math.round(pixels.height * factor)),
    fit: 'fill',
  })
}

/** An embedded document layer's own picture: its image with its own steps applied, at its own size. Embedded document layers inside it are made the same way. */
async function embeddedPicture(
  step: EngineEmbeddedDocument,
  checkpoints: PaintCheckpoints | undefined,
): Promise<RawImage> {
  return pixelsOf(
    await applySteps(baseImage(step.input), step.steps, checkpoints),
  )
}

/** What a step with its own mask made, and the size of the layer image its mask follows, when it follows one. */
interface MaskedWork {
  after: RawImage
  layerImage: { width: number; height: number } | undefined
}

/** A layer or embedded document layer drawn over the picture, with its image's size, for a mask that follows the layer (masks decision 5). */
async function placedWork(
  before: RawImage,
  step: EngineStep,
  checkpoints: PaintCheckpoints | undefined,
): Promise<MaskedWork> {
  if (step.kind === 'layer') {
    return {
      after: await compositeLayer(before, step, checkpoints),
      layerImage:
        step.path === undefined ? undefined : await layerImageSize(step.path),
    }
  }
  if (step.kind === 'embedded-document') {
    const picture = await embeddedPicture(step, checkpoints)
    return {
      after: await compositeImage(before, picture, step),
      layerImage: { width: picture.width, height: picture.height },
    }
  }
  throw new RenderError('Only a layer can have a mask that follows it.')
}

/**
 * Steps drawn through their own mask (masks decisions 3, 5 and 7): applied
 * to the picture, then mixed with the picture before them by the mask.
 * Their output steps, such as a format, join the render's own.
 */
async function maskedSteps(
  before: RawImage,
  step: PlanMasked,
  checkpoints: PaintCheckpoints | undefined,
  outputs: SharpOp[],
): Promise<RawImage> {
  const [only, ...rest] = step.steps
  const work: MaskedWork =
    step.mask.placement !== undefined && only !== undefined && rest.length === 0
      ? await placedWork(before, only, checkpoints)
      : {
          after: await pixelsOf(
            await runSteps(
              fromPixels(before),
              step.steps,
              checkpoints,
              outputs,
            ),
          ),
          layerImage: undefined,
        }
  return maskedResult(
    before,
    work.after,
    step.mask,
    work.layerImage,
    checkpoints,
  )
}

/**
 * A base with steps clipped to it (masks decision 14): the base drawn onto
 * the picture, then the clipped steps, shown only where the base drawn alone
 * on a clear picture of the same size has pixels. The output steps of both
 * join the render's own; those of the base drawn alone are not kept twice.
 */
async function clippedSteps(
  before: RawImage,
  step: PlanClipped,
  checkpoints: PaintCheckpoints | undefined,
  outputs: SharpOp[],
): Promise<RawImage> {
  const withBase = await pixelsOf(
    await runSteps(fromPixels(before), step.base, checkpoints, outputs),
  )
  const clear = { ...before, data: Buffer.alloc(before.data.length) }
  const alone = await pixelsOf(
    await runSteps(fromPixels(clear), step.base, checkpoints, []),
  )
  const after = await pixelsOf(
    await runSteps(fromPixels(withBase), step.steps, checkpoints, outputs),
  )
  return clippedResult(withBase, after, alone)
}

/**
 * Applies the steps in order, each from the picture's pixels as the step
 * before it left them: Sharp does not run the operations of one pipeline in
 * the order they are listed (it resizes before it blurs, tints before it
 * negates, and keeps one blur), so no two steps share a pipeline. Output
 * steps, such as the format, are applied once at the end.
 */
async function applySteps(
  image: Sharp,
  steps: ReadonlyArray<EngineStep>,
  checkpoints: PaintCheckpoints | undefined,
): Promise<Sharp> {
  const outputs: SharpOp[] = []
  const pipeline = await runSteps(image, steps, checkpoints, outputs)
  return applySharpOps(pipeline, outputs, 'output')
}

/** Applies the steps in order, and collects their output steps into `all` for the end. */
async function runSteps(
  image: Sharp,
  steps: ReadonlyArray<EngineStep>,
  checkpoints: PaintCheckpoints | undefined,
  all: SharpOp[],
): Promise<Sharp> {
  let pipeline = image
  for (const step of steps) {
    if (step.kind === 'replace') {
      pipeline = baseImage({ kind: 'file', path: step.path })
      continue
    }
    if (step.kind === 'masked') {
      pipeline = fromPixels(
        await maskedSteps(await pixelsOf(pipeline), step, checkpoints, all),
      )
      continue
    }
    if (step.kind === 'clipped') {
      pipeline = fromPixels(
        await clippedSteps(await pixelsOf(pipeline), step, checkpoints, all),
      )
      continue
    }
    if (step.kind === 'scale') {
      pipeline = await scaled(pipeline, step.factor)
      continue
    }
    if (step.kind === 'lut') {
      pipeline = fromPixels(await lutStep(await pixelsOf(pipeline), step))
      continue
    }
    if (step.kind === 'recipe') {
      pipeline = fromPixels(await recipeStep(await pixelsOf(pipeline), step))
      continue
    }
    if (step.kind === 'depth-blur') {
      pipeline = fromPixels(await depthBlurred(await pixelsOf(pipeline), step))
      continue
    }
    if (step.kind === 'subject-resize') {
      const { region, op } = await subjectCrop(await pixelsOf(pipeline), step)
      pipeline = await sharpStep(fromPixels(region), op, undefined)
      continue
    }
    if (step.kind === 'mask') {
      pipeline = fromPixels(
        await maskedPicture(await pixelsOf(pipeline), step, checkpoints),
      )
      continue
    }
    if (step.kind === 'layer' || step.kind === 'embedded-document') {
      const canvas = await pixelsOf(pipeline)
      pipeline = fromPixels(
        step.kind === 'layer'
          ? await compositeLayer(canvas, step, checkpoints)
          : await compositeImage(
              canvas,
              await embeddedPicture(step, checkpoints),
              step,
            ),
      )
      continue
    }
    const op = sharpOpSchema.parse({ ...step.options, op: step.op })
    all.push(op)
    if (isOutputOp(op)) continue
    pipeline = await sharpStep(pipeline, op, step.blend)
  }
  return pipeline
}

/** Whether the target sizes the picture itself, after the steps have made it. */
function sizesThePicture(target: EncodedTarget): boolean {
  switch (target.kind) {
    case EngineTargetKind.Preview:
    case EngineTargetKind.Thumbnail:
    case EngineTargetKind.WorkflowNode:
      return true
    case EngineTargetKind.Export:
      return target.width !== undefined
    case EngineTargetKind.Intermediate:
      return false
  }
}

interface Built {
  image: Sharp
  /** The picture the steps made, before it was sized; undefined when the target does not size it. */
  picture: { width: number; height: number } | undefined
}

async function build(
  request: EngineRequest,
  target: EncodedTarget,
  checkpoints: PaintCheckpoints | undefined,
): Promise<Built> {
  const original = await originalFormat(request.originalFrom)
  const picture = await applySteps(
    baseImage(request.input),
    request.steps,
    checkpoints,
  )
  if (!sizesThePicture(target)) {
    return {
      image: encode(picture, target, original),
      picture: undefined,
    }
  }
  // Sharp keeps one resize per pipeline, and a second one replaces the
  // first, so the steps' picture is made before it is sized. Its size is read
  // from the pixels, since a file's own header ignores the orientation.
  const pixels = await pixelsOf(picture)
  return {
    image: encode(fromPixels(pixels), target, original),
    picture: { width: pixels.width, height: pixels.height },
  }
}

/** Writes the steps' picture at full size, as sRGB RGBA, as a tile pyramid. */
async function writeTiles(
  request: EngineRequest,
  checkpoints: PaintCheckpoints | undefined,
  partial: string,
): Promise<EngineOutput> {
  const picture = await applySteps(
    baseImage(request.input),
    request.steps,
    checkpoints,
  )
  // pixelsOf reads the steps' picture back through a new pipeline in sRGB;
  // a colourspace set on the steps' own pipeline would replace the last
  // step's, such as a turn to black and white.
  const pixels = await pixelsOf(picture)
  const size = await writePyramid(pixels, partial)
  return {
    width: size.width,
    height: size.height,
    pictureWidth: size.width,
    pictureHeight: size.height,
    bytes: pyramidBytes(size),
    format: 'pyramid',
  }
}

/**
 * Sharp-backed image work. The image is encoded in memory and written beside
 * its destination, then renamed into place, so a failure never leaves half a
 * file and an image can be written over the one it was read from.
 */
export class SharpImageEngine implements ImageEngine {
  readonly #checkpoints: PaintCheckpoints | undefined

  /** `checkpoints` keeps painted layers as drawn so far, so the next render of a painting starts from there; without it every stroke is drawn each time. */
  constructor(checkpoints?: PaintCheckpoints) {
    this.#checkpoints = checkpoints
  }

  async render(request: EngineRequest): Promise<EngineOutput> {
    const partial = path.join(
      path.dirname(request.output),
      `.${randomUUID()}.partial-${path.basename(request.output)}`,
    )
    try {
      const { target } = request
      if (target.kind === EngineTargetKind.Tiles) {
        const output = await writeTiles(request, this.#checkpoints, partial)
        await rename(partial, request.output)
        return output
      }
      const built = await build(request, target, this.#checkpoints)
      const { data, info } = await built.image.toBuffer({
        resolveWithObject: true,
      })
      await writeFile(partial, data)
      await rename(partial, request.output)
      return {
        width: info.width,
        height: info.height,
        pictureWidth: built.picture?.width ?? info.width,
        pictureHeight: built.picture?.height ?? info.height,
        bytes: info.size,
        format: info.format,
      }
    } catch (error) {
      await rm(partial, { force: true })
      if (error instanceof RenderError) throw error
      throw new RenderError(
        `The image could not be rendered: ${plainReason(error)}`,
        { cause: error },
      )
    }
  }

  previewCopy(input: string, output: string): Promise<EngineOutput> {
    return this.render({
      input: { kind: 'file', path: input },
      steps: [],
      target: { kind: EngineTargetKind.Tiles },
      output,
    })
  }
}
