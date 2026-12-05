import { HEAL_RELAX_PASSES } from '@/features/painting/sampled-strokes'
import { RenderProgram } from '@/features/render-engine/programs'
import { PassBlend, TextureFormat } from '@/features/render-engine/renderer'
import type {
  RendererTexture,
  TextureRegion,
  TextureSize,
} from '@/features/render-engine/renderer'
import { DAB_NUMBERS } from '@/features/render-engine/stroke-draws'
import type { CloneDraw, HealDraw } from '@/features/render-engine/stroke-draws'
import { clearDabs } from '@/features/render-engine/stroke-drawing-tools'
import type { StrokeTools } from '@/features/render-engine/stroke-drawing-tools'

const WHITE = [1, 1, 1]

type Sampled = CloneDraw | HealDraw
type Box = Sampled['box']

function regionOf(box: Box): TextureRegion {
  return {
    left: box.left,
    top: box.top,
    width: box.right - box.left,
    height: box.bottom - box.top,
  }
}

/** Draws `laid`'s part `box` back into the picture, so a pass that reads the picture can write it. */
function putBack(
  laid: RendererTexture,
  box: Box,
  picture: RendererTexture,
  tools: StrokeTools,
): void {
  tools.renderer.copyRegion(laid, regionOf(box), picture, {
    left: box.left,
    top: box.top,
  })
}

/** The stroke's dabs in white, as `Dab` draws paint, for how much the stroke covers each pixel. */
function coverOf(
  draw: Sampled,
  picture: TextureSize,
  tools: StrokeTools,
): RendererTexture {
  const dabs = tools.borrowed.take(picture, TextureFormat.Rgba8)
  clearDabs(dabs, tools.renderer)
  if (draw.cover.length === 0) return dabs
  tools.renderer.runPass({
    program: RenderProgram.Dab,
    inputs: [],
    uniforms: [
      dabs.width,
      dabs.height,
      ...WHITE,
      draw.hardness,
      draw.flow,
      ...draw.clip,
    ],
    output: dabs,
    blend: PassBlend.Over,
    instances: draw.cover,
  })
  return dabs
}

/** The pixels one live dab can change: as far as it reaches from its middle, within the brush's box. Undefined when that is none. */
function liveDabBox(
  box: Box,
  [x = 0, y = 0, radiusX = 0, radiusY = 0]: Float32Array,
): Box | undefined {
  const left = Math.max(box.left, Math.floor(x - radiusX))
  const top = Math.max(box.top, Math.floor(y - radiusY))
  const right = Math.min(box.right, Math.ceil(x + radiusX))
  const bottom = Math.min(box.bottom, Math.ceil(y + radiusY))
  if (right <= left || bottom <= top) return undefined
  return { left, top, right, bottom }
}

/** How a live copy lays its dabs: the brush's hardness, flow and opacity. */
interface LiveBrush {
  hardness: number
  flow: number
  opacity: number
}

/**
 * Clones `picture` in place dab by dab, as `cloneLive` does: each dab copies
 * the picture as it is just before it, its coverage building up in a float
 * texture as paint's does, the picture and the coverage rounded to 8 bits
 * after every dab.
 * Gives that coverage.
 */
function cloneLiveOn(
  draw: Sampled,
  brush: LiveBrush,
  picture: RendererTexture,
  tools: StrokeTools,
): RendererTexture {
  const { renderer, borrowed } = tools
  const covered = borrowed.take(picture, TextureFormat.Rgba8)
  clearDabs(covered, renderer)
  const nextCovered = borrowed.take(picture, TextureFormat.Rgba8)
  const laid = borrowed.take(picture, TextureFormat.Rgba8)
  for (let at = 0; at < draw.dabs.length; at += DAB_NUMBERS) {
    const dab = draw.dabs.subarray(at, at + DAB_NUMBERS)
    if ((dab[2] ?? 0) <= 0 || (dab[3] ?? 0) <= 0) continue
    const box = liveDabBox(draw.box, dab)
    if (box === undefined) continue
    const uniforms = [
      ...dab,
      brush.hardness,
      brush.flow,
      brush.opacity,
      ...draw.offset,
      ...draw.liveClip,
    ]
    const region = regionOf(box)
    renderer.runPass({
      program: RenderProgram.CloneLiveLay,
      inputs: [picture, covered],
      uniforms,
      output: laid,
      region,
    })
    renderer.runPass({
      program: RenderProgram.CloneLiveCover,
      inputs: [covered],
      uniforms,
      output: nextCovered,
      region,
    })
    putBack(laid, box, picture, tools)
    putBack(nextCovered, box, covered, tools)
  }
  return covered
}

/** A clone drawn on the picture as `clone.ts` draws it: from the picture as it was, in one pass, or live, dab by dab. */
export function cloneOn(
  draw: CloneDraw,
  picture: RendererTexture,
  tools: StrokeTools,
): void {
  if (draw.live) {
    cloneLiveOn(draw, draw, picture, tools)
    return
  }
  const dabs = coverOf(draw, picture, tools)
  const laid = tools.borrowed.take(picture, TextureFormat.Rgba8)
  tools.renderer.runPass({
    program: RenderProgram.CloneMix,
    inputs: [picture, dabs],
    uniforms: [draw.opacity, ...draw.offset],
    output: laid,
    region: regionOf(draw.box),
  })
  putBack(laid, draw.box, picture, tools)
}

/** One level of a heal's solve: its values and how much of each is known. */
interface Level {
  values: RendererTexture
  known: RendererTexture
}

function halved({ width, height }: TextureSize): TextureSize {
  return { width: Math.ceil(width / 2), height: Math.ceil(height / 2) }
}

/** The solve's levels, from the area down to a single pixel, each pulled from the one before (`solveMembrane`). */
function levelsOf(first: Level, tools: StrokeTools): Level[] {
  const { renderer, borrowed } = tools
  const levels = [first]
  for (let fine = first; fine.values.width > 1 || fine.values.height > 1; ) {
    const size = halved(fine.values)
    const values = borrowed.take(size, TextureFormat.Rgba32Float)
    const known = borrowed.take(size, TextureFormat.Rgba32Float)
    const inputs = [fine.values, fine.known]
    renderer.runPass({
      program: RenderProgram.HealPull,
      inputs,
      uniforms: [0],
      output: values,
    })
    renderer.runPass({
      program: RenderProgram.HealPull,
      inputs,
      uniforms: [1],
      output: known,
    })
    fine = { values, known }
    levels.push(fine)
  }
  return levels
}

/** The solve's answer over the area: the coarsest level's values, pushed down a level at a time and relaxed `HEAL_RELAX_PASSES` times at each. */
function solved(
  levels: ReadonlyArray<Level>,
  tools: StrokeTools,
): RendererTexture {
  const { renderer, borrowed } = tools
  const coarsest = levels.at(-1)
  if (coarsest === undefined)
    throw new RangeError('A solve has at least one level.')
  let answer = coarsest.values
  for (let index = levels.length - 2; index >= 0; index -= 1) {
    const level = levels[index]
    if (level === undefined) continue
    let next = borrowed.take(level.values, TextureFormat.Rgba32Float)
    let spare = borrowed.take(level.values, TextureFormat.Rgba32Float)
    renderer.runPass({
      program: RenderProgram.HealPush,
      inputs: [level.values, level.known, answer],
      uniforms: [],
      output: next,
    })
    for (let pass = 0; pass < HEAL_RELAX_PASSES; pass += 1) {
      renderer.runPass({
        program: RenderProgram.HealRelax,
        inputs: [level.values, level.known, next],
        uniforms: [],
        output: spare,
      })
      ;[next, spare] = [spare, next]
    }
    answer = next
  }
  return answer
}

/**
 * A heal drawn on the picture as `heal.ts` draws it: what it copies (the
 * picture, or a live clone at full hardness, flow and opacity on a copy of
 * it), the difference from it known round the brush, filled under the brush
 * by the solve, and the copy with the answer laid by how much the brush
 * covers.
 */
export function healOn(
  draw: HealDraw,
  picture: RendererTexture,
  tools: StrokeTools,
): void {
  const { renderer, borrowed } = tools
  const dabs = coverOf(draw, picture, tools)
  let source = picture
  let covered = picture
  if (draw.live) {
    source = borrowed.take(picture, TextureFormat.Rgba8)
    renderer.copyRegion(
      picture,
      { left: 0, top: 0, width: picture.width, height: picture.height },
      source,
      { left: 0, top: 0 },
    )
    covered = cloneLiveOn(
      draw,
      { hardness: 1, flow: 1, opacity: 1 },
      source,
      tools,
    )
  }
  const area = regionOf(draw.area)
  const size = {
    width: Math.ceil(area.width / draw.step),
    height: Math.ceil(area.height / draw.step),
  }
  const place = [draw.opacity, ...draw.offset, draw.area.left, draw.area.top]
  const seed = [...place, draw.step, area.width, area.height]
  const first: Level = {
    values: borrowed.take(size, TextureFormat.Rgba32Float),
    known: borrowed.take(size, TextureFormat.Rgba32Float),
  }
  const seedInputs = [picture, source, dabs]
  renderer.runPass({
    program: RenderProgram.HealSeed,
    inputs: seedInputs,
    uniforms: [0, ...seed],
    output: first.values,
  })
  renderer.runPass({
    program: RenderProgram.HealSeed,
    inputs: seedInputs,
    uniforms: [1, ...seed],
    output: first.known,
  })
  const answer = solved(levelsOf(first, tools), tools)
  const laid = borrowed.take(picture, TextureFormat.Rgba8)
  renderer.runPass({
    program: RenderProgram.HealFinish,
    inputs: [picture, source, covered, dabs, answer],
    uniforms: [...place, draw.live ? 1 : 0, draw.step],
    output: laid,
    region: area,
  })
  putBack(laid, draw.area, picture, tools)
}
