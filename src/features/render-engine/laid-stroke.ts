import type {
  HeldDabs,
  KeptDabs,
  TakenDabs,
} from '@/features/render-engine/kept-dabs'
import { RenderProgram } from '@/features/render-engine/programs'
import type { RenderCache } from '@/features/render-engine/render-cache'
import { RenderPlanError } from '@/features/render-engine/render-engine-errors'
import type { LaidNode } from '@/features/render-engine/render-graph'
import { TextureFormat } from '@/features/render-engine/renderer'
import type {
  Renderer,
  RendererTexture,
  TextureSize,
} from '@/features/render-engine/renderer'
import {
  checkSize,
  drawDabs,
  layDabs,
  opened,
} from '@/features/render-engine/stroke-drawing'
import {
  Borrowed,
  clearDabs,
} from '@/features/render-engine/stroke-drawing-tools'
import type { StrokeTools } from '@/features/render-engine/stroke-drawing-tools'
import { dabCount } from '@/features/render-engine/stroke-draws'
import type { LayDraw } from '@/features/render-engine/stroke-draws'
import type { TexturePool } from '@/features/render-engine/texture-pool'

/** Where a laid stroke keeps its dabs, and the key they are kept by. */
export interface DabsKeeping {
  kept: KeptDabs
  cache: RenderCache
  key: string
}

/** The change's settled dabs, drawn on the ones kept of the last change when it was kept, else on a cleared texture from the pool; undefined when none settled. */
function heldDabs(
  draw: LayDraw,
  taken: TakenDabs | undefined,
  key: string,
  size: TextureSize,
  pool: TexturePool,
  renderer: Renderer,
): HeldDabs | undefined {
  const settled = taken?.settled ?? 0
  if (settled === 0) return undefined
  const texture = taken?.texture ?? pool.acquire(size, TextureFormat.Rgba8)
  try {
    if (taken?.texture === undefined) clearDabs(texture, renderer)
    drawDabs(draw, texture, renderer, taken?.drawn ?? 0, settled)
  } catch (error) {
    pool.release(texture)
    throw error
  }
  return { key, texture, count: settled }
}

/** All the change's dabs: the settled ones as they are when there are no others, else a copy of them with the rest drawn on it. */
function allDabs(
  draw: LayDraw,
  held: HeldDabs | undefined,
  size: TextureSize,
  { renderer, borrowed }: StrokeTools,
): RendererTexture {
  const count = dabCount(draw)
  if (held !== undefined && held.count === count) return held.texture
  const dabs = borrowed.take(size, TextureFormat.Rgba8)
  if (held === undefined) clearDabs(dabs, renderer)
  else {
    renderer.copyRegion(
      held.texture,
      { left: 0, top: 0, width: size.width, height: size.height },
      dabs,
      { left: 0, top: 0 },
    )
  }
  drawDabs(draw, dabs, renderer, held?.count ?? 0)
  return dabs
}

/**
 * Draws a laid node (decision 40): the stroke's dabs laid on its input in
 * float colour (opened first when the input is an 8-bit picture), then
 * rounded into `output` once. The dabs this change shares with the last of
 * its series have settled: they are drawn on the ones kept of the last
 * change, which hold the first of them already, and kept for the next. The
 * rest are drawn on a copy, so they are not kept.
 */
export function drawLaid(
  node: LaidNode,
  input: RendererTexture,
  output: RendererTexture,
  keeping: DabsKeeping,
  renderer: Renderer,
  pool: TexturePool,
): void {
  const { draw } = node
  if (draw === undefined) {
    throw new RenderPlanError(`"${node.key}" came without its stroke.`)
  }
  checkSize(node, input, output)
  const tools = { renderer, borrowed: new Borrowed(pool) }
  const { kept, cache, key } = keeping
  let held: HeldDabs | undefined
  try {
    const under =
      input.format === TextureFormat.Rgba32Float ? input : opened(input, tools)
    const taken = kept.take(node.series, draw, node, cache)
    held = heldDabs(draw, taken, key, node, pool, renderer)
    const dabs = allDabs(draw, held, node, tools)
    const laid = tools.borrowed.take(node, TextureFormat.Rgba32Float)
    layDabs(draw, under, dabs, laid, renderer)
    renderer.runPass({
      program: RenderProgram.StrokeClose,
      inputs: [laid],
      uniforms: [],
      output,
    })
  } catch (error) {
    if (held !== undefined) pool.release(held.texture)
    throw error
  } finally {
    tools.borrowed.giveBack()
  }
  kept.keep(node.series, draw, node, cache, held)
}
