import type { Canvas, PictureSize } from '@/features/pipeline/canvas'
import { parseBackground } from '@/features/pipeline/canvas'
import { BrowserStartKind } from '@/features/pipeline/plan/browser-plan'
import type {
  BrowserRenderPlan,
  BrowserStep,
} from '@/features/pipeline/plan/browser-plan'
import type { DrawnPicture } from '@/features/render-engine/browser-version'
import { RenderProgram } from '@/features/render-engine/programs'
import { RenderPlanError } from '@/features/render-engine/render-engine-errors'
import { RenderNodeKind } from '@/features/render-engine/render-graph'
import type {
  PassNode,
  RenderNode,
  RenderRequest,
} from '@/features/render-engine/render-graph'
import { PixelSourceKind } from '@/features/render-engine/renderer'

const COLOUR_CHANNEL_MAX = 255
/** How far, in pixels, a fetched picture may be from the preview size and still count as at the preview scale: rounding on either side. */
const SCALE_SLACK_PIXELS = 1

/** What the picture the engine draws starts from, once the browser has it. */
export const StartPictureKind = {
  /** The plan's blank canvas, which the engine fills itself. */
  Canvas: 'canvas',
  /** A picture the browser fetched: an AI result's preview copy or the server's picture. */
  Bitmap: 'bitmap',
} as const

export type LoadedStart =
  | { kind: typeof StartPictureKind.Canvas }
  | {
      kind: typeof StartPictureKind.Bitmap
      /** Names the picture by what it shows, so the engine keeps it while it is drawn from. */
      key: string
      bitmap: ImageBitmap
      /** The size of what it is a picture of, in its own pixels. */
      size: PictureSize
    }

/** What the engine is asked to draw for a plan, and the size of what it draws in its own pixels. */
export interface EngineRender {
  request: RenderRequest
  size: PictureSize
}

function previewSide(side: number, scale: number): number {
  return Math.max(1, Math.round(side * scale))
}

function fill(canvas: Canvas, scale: number): PassNode {
  const width = previewSide(canvas.width, scale)
  const height = previewSide(canvas.height, scale)
  const { r, g, b, alpha } = parseBackground(canvas.background)
  return {
    kind: RenderNodeKind.Pass,
    key: `fill:${width}x${height}:${canvas.background}`,
    program: RenderProgram.Fill,
    inputs: [],
    uniforms: [
      r / COLOUR_CHANNEL_MAX,
      g / COLOUR_CHANNEL_MAX,
      b / COLOUR_CHANNEL_MAX,
      alpha,
    ],
    width,
    height,
  }
}

interface Started {
  nodes: RenderNode[]
  picture: DrawnPicture
  size: PictureSize
}

function startOf(plan: BrowserRenderPlan, start: LoadedStart): Started {
  if (plan.start.kind === BrowserStartKind.Canvas) {
    if (start.kind !== StartPictureKind.Canvas) {
      throw new RenderPlanError('The plan starts from a blank canvas.')
    }
    const node = fill(plan.start.canvas, plan.scale)
    return {
      nodes: [node],
      picture: node,
      size: {
        width: plan.start.canvas.width,
        height: plan.start.canvas.height,
      },
    }
  }
  if (start.kind !== StartPictureKind.Bitmap) {
    throw new RenderPlanError(
      'The plan starts from an image the browser fetches.',
    )
  }
  const { key, bitmap, size } = start
  return {
    nodes: [
      {
        kind: RenderNodeKind.Image,
        key,
        source: { kind: PixelSourceKind.Bitmap, bitmap },
      },
    ],
    picture: { key, width: bitmap.width, height: bitmap.height },
    size,
  }
}

/** Steps are drawn with their pixel options at the preview scale, so the picture they start on must be at it too. */
function checkScale(started: Started, scale: number): void {
  const { picture, size } = started
  const off =
    Math.abs(picture.width - previewSide(size.width, scale)) >
      SCALE_SLACK_PIXELS ||
    Math.abs(picture.height - previewSide(size.height, scale)) >
      SCALE_SLACK_PIXELS
  if (off) {
    throw new RenderPlanError(
      `The picture "${picture.key}" is ${picture.width}×${picture.height}, which is not at the preview scale of its ${size.width}×${size.height} pixels.`,
    )
  }
}

function drawStep(step: BrowserStep, input: DrawnPicture): PassNode[] {
  const passes = [...step.version.passes(step.step, input)]
  if (passes.length === 0) {
    throw new RenderPlanError(
      `The browser version of ${step.stepId} draws nothing.`,
    )
  }
  return passes
}

/**
 * The render graph the browser engine draws for a plan (section 4 of the
 * browser preview to-do): the start (a blank canvas filled at the preview
 * scale, or a fetched picture) and then every browser step on the picture
 * before it. The last node is the picture shown.
 */
export function engineRender(
  plan: BrowserRenderPlan,
  start: LoadedStart,
): EngineRender {
  const started = startOf(plan, start)
  if (plan.steps.length === 0) {
    return {
      request: { nodes: started.nodes, target: started.picture.key },
      size: started.size,
    }
  }
  if (start.kind === StartPictureKind.Bitmap) checkScale(started, plan.scale)
  const nodes = [...started.nodes]
  let picture = started.picture
  for (const step of plan.steps) {
    const passes = drawStep(step, picture)
    nodes.push(...passes)
    const last = passes[passes.length - 1] ?? picture
    picture = { key: last.key, width: last.width, height: last.height }
  }
  return {
    request: { nodes, target: picture.key },
    size: {
      width: Math.round(picture.width / plan.scale),
      height: Math.round(picture.height / plan.scale),
    },
  }
}
