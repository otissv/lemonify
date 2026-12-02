import { RenderProgram } from '@/features/render-engine/programs'
import { RenderPlanError } from '@/features/render-engine/render-engine-errors'
import type { StrokesNode } from '@/features/render-engine/render-graph'
import { PassBlend, TextureFormat } from '@/features/render-engine/renderer'
import type {
  Renderer,
  RendererTexture,
  TextureRegion,
  TextureSize,
} from '@/features/render-engine/renderer'
import {
  DAB_NUMBERS,
  StrokeDrawKind,
} from '@/features/render-engine/stroke-draws'
import type { LayDraw, SmudgeDraw } from '@/features/render-engine/stroke-draws'
import type { TexturePool } from '@/features/render-engine/texture-pool'

const SEE_THROUGH = [0, 0, 0, 0]

/** Textures a stroke node borrows from the pool while it draws, all given back when it is done. */
class Borrowed {
  readonly #textures: RendererTexture[] = []

  constructor(private readonly pool: TexturePool) {}

  take(size: TextureSize, format: TextureFormat): RendererTexture {
    const texture = this.pool.acquire(size, format)
    this.#textures.push(texture)
    return texture
  }

  giveBack(): void {
    for (const texture of this.#textures.splice(0)) this.pool.release(texture)
  }
}

interface StrokeTools {
  renderer: Renderer
  borrowed: Borrowed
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
  { renderer, borrowed }: StrokeTools,
): void {
  let held = borrowed.take(picture, TextureFormat.Rgba32Float)
  let next = borrowed.take(picture, TextureFormat.Rgba32Float)
  const dabs = borrowed.take(picture, TextureFormat.Rgba8)
  renderer.runPass({
    program: RenderProgram.StrokeOpen,
    inputs: [picture],
    uniforms: [],
    output: held,
  })
  for (const draw of run) {
    renderer.runPass({
      program: RenderProgram.Fill,
      inputs: [],
      uniforms: SEE_THROUGH,
      output: dabs,
    })
    renderer.runPass({
      program: RenderProgram.Dab,
      inputs: [],
      uniforms: [
        picture.width,
        picture.height,
        ...draw.colour,
        draw.hardness,
        draw.flow,
        ...draw.clip,
      ],
      output: dabs,
      blend: PassBlend.Over,
      instances: draw.dabs,
    })
    renderer.runPass({
      program: RenderProgram.LayStroke,
      inputs: [held, dabs],
      uniforms: [draw.opacity, draw.erase ? 1 : 0],
      output: next,
    })
    ;[held, next] = [next, held]
  }
  renderer.runPass({
    program: RenderProgram.StrokeClose,
    inputs: [held],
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

/**
 * Draws a strokes node: its input copied into `output`, then each stroke on
 * it in order, runs of paint and eraser strokes together and each smudge on
 * its own, with textures borrowed from the pool and given back.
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
  if (input.width !== node.width || input.height !== node.height) {
    throw new RenderPlanError(
      `"${node.key}" is not the size of "${node.input}", which it draws on.`,
    )
  }
  const tools = { renderer, borrowed: new Borrowed(pool) }
  try {
    renderer.copyRegion(
      input,
      { left: 0, top: 0, width: input.width, height: input.height },
      output,
      { left: 0, top: 0 },
    )
    let run: LayDraw[] = []
    for (const draw of node.draws) {
      if (draw.kind === StrokeDrawKind.Lay) {
        run.push(draw)
        continue
      }
      if (run.length > 0) layRun(run, output, tools)
      run = []
      smudgeOn(draw, output, tools)
    }
    if (run.length > 0) layRun(run, output, tools)
  } finally {
    tools.borrowed.giveBack()
  }
}
