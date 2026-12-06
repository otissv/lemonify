import { RenderProgram } from '@/features/render-engine/programs'
import { RenderPlanError } from '@/features/render-engine/render-engine-errors'
import type {
  LaidNode,
  StrokesNode,
} from '@/features/render-engine/render-graph'
import {
  PassBlend,
  PixelSourceKind,
  TextureFormat,
} from '@/features/render-engine/renderer'
import type {
  Renderer,
  RendererTexture,
  TextureRegion,
  TextureSize,
} from '@/features/render-engine/renderer'
import {
  DAB_NUMBERS,
  dabsBetween,
  StrokeDrawKind,
} from '@/features/render-engine/stroke-draws'
import type {
  FillDraw,
  LayDraw,
  PlainDraw,
  SelectedDraw,
  SmudgeDraw,
  StrokeDraw,
} from '@/features/render-engine/stroke-draws'
import { cloneOn, healOn } from '@/features/render-engine/sampled-drawing'
import {
  Borrowed,
  clearDabs,
} from '@/features/render-engine/stroke-drawing-tools'
import type { StrokeTools } from '@/features/render-engine/stroke-drawing-tools'
import type { TexturePool } from '@/features/render-engine/texture-pool'
/** Draws a stroke's dabs `from` up to `to` (all that are left when absent) over what `dabs` holds, as `Dab` blends each over the last. */
export function drawDabs(
  draw: LayDraw,
  dabs: RendererTexture,
  renderer: Renderer,
  from = 0,
  to?: number,
): void {
  const instances = dabsBetween(draw, from, to)
  if (instances.length === 0) return
  renderer.runPass({
    program: RenderProgram.Dab,
    inputs: [],
    uniforms: [
      dabs.width,
      dabs.height,
      ...draw.colour,
      draw.hardness,
      draw.flow,
      ...draw.clip,
    ],
    output: dabs,
    blend: PassBlend.Over,
    instances,
  })
}

export function layDabs(
  draw: Pick<LayDraw, 'opacity' | 'erase'>,
  held: RendererTexture,
  dabs: RendererTexture,
  output: RendererTexture,
  renderer: Renderer,
): void {
  renderer.runPass({
    program: RenderProgram.LayStroke,
    inputs: [held, dabs],
    uniforms: [draw.opacity, draw.erase ? 1 : 0],
    output,
  })
}

/** The picture opened in float colour, as `LayStroke` reads it. */
export function opened(
  picture: RendererTexture,
  tools: StrokeTools,
): RendererTexture {
  const held = tools.borrowed.take(picture, TextureFormat.Rgba32Float)
  tools.renderer.runPass({
    program: RenderProgram.StrokeOpen,
    inputs: [picture],
    uniforms: [],
    output: held,
  })
  return held
}

/**
 * Lays each stroke of the run in turn on `held`, in float colour, between
 * borrowed textures, the last into `output` when one is given. `held` is
 * only read, never drawn on, since it may be a picture the cache keeps.
 * Gives the texture holding the run laid.
 */
function layEach(
  run: ReadonlyArray<LayDraw>,
  held: RendererTexture,
  tools: StrokeTools,
  output?: RendererTexture,
): RendererTexture {
  const { renderer, borrowed } = tools
  const dabs = borrowed.take(held, TextureFormat.Rgba8)
  let under = held
  let spare: RendererTexture | undefined
  for (const [index, draw] of run.entries()) {
    const last = index === run.length - 1
    const target =
      last && output !== undefined
        ? output
        : (spare ?? borrowed.take(held, TextureFormat.Rgba32Float))
    clearDabs(dabs, renderer)
    drawDabs(draw, dabs, renderer)
    layDabs(draw, under, dabs, target, renderer)
    if (under !== held) spare = under
    under = target
  }
  return under
}

/**
 * A run of paint and eraser strokes laid on the picture as the server lays
 * a run in one libvips composite (`paint-renderer.ts`): each stroke's dabs
 * drawn on their own as its SVG is, then put on the picture, which stays in
 * float colour between the strokes and is rounded to 8 bits once at the end.
 */
function layRun(
  run: ReadonlyArray<LayDraw>,
  picture: RendererTexture,
  tools: StrokeTools,
): void {
  const laid = layEach(run, opened(picture, tools), tools)
  tools.renderer.runPass({
    program: RenderProgram.StrokeClose,
    inputs: [laid],
    uniforms: [],
    output: picture,
  })
}

const CHANNELS = 4

/**
 * A fill put on the picture as the server lays it in a run of its own: its
 * pixels, worked out on the CPU as the server works them out, taken as the
 * dabs a paint stroke would leave, then laid with its opacity in float
 * colour and rounded once.
 */
function fillOn(
  draw: FillDraw,
  picture: RendererTexture,
  tools: StrokeTools,
): void {
  const { renderer, borrowed } = tools
  const { width, height } = picture
  if (draw.pixels.length !== width * height * CHANNELS) {
    throw new RenderPlanError(
      'A fill came at another size than the picture it is drawn on.',
    )
  }
  const held = opened(picture, tools)
  const dabs = borrowed.take(picture, TextureFormat.Rgba8)
  renderer.upload(dabs, {
    kind: PixelSourceKind.Pixels,
    pixels: { width, height, data: draw.pixels },
  })
  const laid = borrowed.take(picture, TextureFormat.Rgba32Float)
  layDabs(draw, held, dabs, laid, renderer)
  renderer.runPass({
    program: RenderProgram.StrokeClose,
    inputs: [laid],
    uniforms: [],
    output: picture,
  })
}

/** The pixels one smudge dab can change: as far as it reaches from its middle, on the painting and the picture. Undefined when that is none. */
function dabBox(
  draw: SmudgeDraw,
  picture: TextureSize,
  [x, y, radiusX, radiusY]: readonly [number, number, number, number],
): TextureRegion | undefined {
  const [reachX, reachY] = draw.reach
  const nearX = Math.min(reachX, Math.ceil(radiusX))
  const nearY = Math.min(reachY, Math.ceil(radiusY))
  const left = Math.max(x - nearX, draw.painting.left, 0)
  const top = Math.max(y - nearY, draw.painting.top, 0)
  const right = Math.min(x + nearX + 1, draw.painting.right, picture.width)
  const bottom = Math.min(y + nearY + 1, draw.painting.bottom, picture.height)
  if (right <= left || bottom <= top) return undefined
  return { left, top, width: right - left, height: bottom - top }
}

function dabAt(
  dabs: Float32Array,
  index: number,
): readonly [number, number, number, number] {
  const at = index * DAB_NUMBERS
  return [
    dabs[at] ?? 0,
    dabs[at + 1] ?? 0,
    dabs[at + 2] ?? 0,
    dabs[at + 3] ?? 0,
  ]
}

/**
 * A smudge drawn as the server's `smudge.ts` draws it, dab by dab, since
 * each dab picks up what the one before it laid down: the first dab picks
 * the colour under it up, in float colour, and each later one lays what the
 * brush carries down and takes up what it lands on. The picture changes in
 * place, a dab's pixels at a time.
 */
function smudgeOn(
  draw: SmudgeDraw,
  picture: RendererTexture,
  { renderer, borrowed }: StrokeTools,
): void {
  const count = draw.dabs.length / DAB_NUMBERS
  if (count < 2) return
  const [reachX, reachY] = draw.reach
  const span = { width: 2 * reachX + 1, height: 2 * reachY + 1 }
  let carried = borrowed.take(span, TextureFormat.Rgba32Float)
  let next = borrowed.take(span, TextureFormat.Rgba32Float)
  const laid = borrowed.take(picture, TextureFormat.Rgba8)
  const { left, top, right, bottom } = draw.painting
  const painting = [left, top, right, bottom]
  const [firstX, firstY] = dabAt(draw.dabs, 0)
  renderer.runPass({
    program: RenderProgram.SmudgePickUp,
    inputs: [picture],
    uniforms: [firstX, firstY, reachX, reachY, ...painting],
    output: carried,
  })
  for (let index = 1; index < count; index += 1) {
    const dab = dabAt(draw.dabs, index)
    const [, , radiusX, radiusY] = dab
    if (radiusX <= 0 || radiusY <= 0) continue
    const box = dabBox(draw, picture, dab)
    if (box === undefined) continue
    const uniforms = [
      ...dab,
      reachX,
      reachY,
      draw.keep,
      draw.hardness,
      ...draw.clip,
      ...painting,
    ]
    renderer.runPass({
      program: RenderProgram.SmudgeCarry,
      inputs: [carried, picture],
      uniforms,
      output: next,
    })
    renderer.runPass({
      program: RenderProgram.SmudgeLay,
      inputs: [carried, picture],
      uniforms,
      output: laid,
      region: box,
    })
    renderer.copyRegion(laid, box, picture, { left: box.left, top: box.top })
    ;[carried, next] = [next, carried]
  }
}

export function checkSize(
  node: StrokesNode | LaidNode,
  input: RendererTexture,
  output: RendererTexture,
): void {
  const fits = (texture: RendererTexture): boolean =>
    texture.width === node.width && texture.height === node.height
  if (!fits(input) || !fits(output)) {
    throw new RenderPlanError(
      `"${node.key}" is not the size of "${node.input}", which it draws on.`,
    )
  }
}

/** The strokes of a node to be left unrounded: paint and eraser strokes only, since a smudge, clone or heal is not laid in a run. */
function unroundedRun(
  node: StrokesNode,
  draws: ReadonlyArray<StrokeDraw>,
): LayDraw[] {
  const run: LayDraw[] = []
  for (const draw of draws) {
    if (draw.kind !== StrokeDrawKind.Lay) {
      throw new RenderPlanError(
        `"${node.key}" leaves a smudge unrounded; only paint and eraser strokes can be.`,
      )
    }
    run.push(draw)
  }
  return run
}

/** Draws the node's strokes in order on `output`, which holds its input: runs of paint and eraser strokes together and each smudge, clone, heal or fill on its own. */
function drawInOrder(
  draws: ReadonlyArray<StrokeDraw>,
  output: RendererTexture,
  tools: StrokeTools,
): void {
  let run: LayDraw[] = []
  for (const draw of draws) {
    if (draw.kind === StrokeDrawKind.Lay) {
      run.push(draw)
      continue
    }
    if (run.length > 0) layRun(run, output, tools)
    run = []
    if (draw.kind === StrokeDrawKind.Selected) selectedOn(draw, output, tools)
    else drawAlone(draw, output, tools)
  }
  if (run.length > 0) layRun(run, output, tools)
}

/** Draws one stroke on the picture on its own: paint or the eraser as a run of one. */
function drawAlone(
  draw: PlainDraw,
  picture: RendererTexture,
  tools: StrokeTools,
): void {
  if (draw.kind === StrokeDrawKind.Lay) layRun([draw], picture, tools)
  else if (draw.kind === StrokeDrawKind.Smudge) smudgeOn(draw, picture, tools)
  else if (draw.kind === StrokeDrawKind.Clone) cloneOn(draw, picture, tools)
  else if (draw.kind === StrokeDrawKind.Fill) fillOn(draw, picture, tools)
  else healOn(draw, picture, tools)
}

/** Each selection's coverage as the RGBA pixels `SelectionMix` reads, worked out once: a draw is drawn again on every frame. */
const MASK_PIXELS = new WeakMap<Uint8Array, Uint8Array<ArrayBuffer>>()

function maskPixels(mask: Uint8Array): Uint8Array<ArrayBuffer> {
  const known = MASK_PIXELS.get(mask)
  if (known !== undefined) return known
  const pixels = new Uint8Array(mask.length * CHANNELS)
  for (const [at, share] of mask.entries()) pixels[at * CHANNELS] = share
  MASK_PIXELS.set(mask, pixels)
  return pixels
}

/**
 * A stroke made under a selection, as `paint-renderer.ts` draws it
 * (painting decision 41): the picture kept as it was, the stroke drawn on
 * it on its own, then the two mixed by how much the selection covers each
 * pixel.
 */
function selectedOn(
  draw: SelectedDraw,
  picture: RendererTexture,
  tools: StrokeTools,
): void {
  const { renderer, borrowed } = tools
  const { width, height } = picture
  if (draw.mask.length !== width * height) {
    throw new RenderPlanError(
      'A selection came at another size than the picture it is drawn on.',
    )
  }
  const whole = { left: 0, top: 0, width, height }
  const before = borrowed.take(picture, TextureFormat.Rgba8)
  renderer.copyRegion(picture, whole, before, { left: 0, top: 0 })
  drawAlone(draw.inner, picture, tools)
  const mask = borrowed.take(picture, TextureFormat.Rgba8)
  renderer.upload(mask, {
    kind: PixelSourceKind.Pixels,
    pixels: { width, height, data: maskPixels(draw.mask) },
  })
  const mixed = borrowed.take(picture, TextureFormat.Rgba8)
  renderer.runPass({
    program: RenderProgram.SelectionMix,
    inputs: [before, picture, mask],
    uniforms: [],
    output: mixed,
  })
  renderer.copyRegion(mixed, whole, picture, { left: 0, top: 0 })
}

/**
 * Draws a strokes node: its input copied into `output`, then each stroke on
 * it in order, runs of paint and eraser strokes together and each smudge on
 * its own, with textures borrowed from the pool and given back. An
 * unrounded node lays its run on its input (opened first when it is an
 * 8-bit picture, as it is when the strokes before left it unrounded
 * already) into `output`, a float texture, and leaves it unrounded for the
 * next stroke to be laid on.
 */
export function drawStrokes(
  node: StrokesNode,
  input: RendererTexture,
  output: RendererTexture,
  renderer: Renderer,
  pool: TexturePool,
): void {
  if (node.draws === undefined) {
    throw new RenderPlanError(`"${node.key}" came without its strokes.`)
  }
  checkSize(node, input, output)
  const tools = { renderer, borrowed: new Borrowed(pool) }
  try {
    if (node.unrounded === true) {
      const run = unroundedRun(node, node.draws)
      const held =
        input.format === TextureFormat.Rgba32Float
          ? input
          : opened(input, tools)
      layEach(run, held, tools, output)
      return
    }
    renderer.copyRegion(
      input,
      { left: 0, top: 0, width: input.width, height: input.height },
      output,
      { left: 0, top: 0 },
    )
    drawInOrder(node.draws, output, tools)
  } finally {
    tools.borrowed.giveBack()
  }
}
