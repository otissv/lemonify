import { createHash } from 'node:crypto'

import sharp from 'sharp'
import type { Blend, OverlayOptions } from 'sharp'

import type { SmudgeStroke, Stroke } from '@/features/painting/stroke'

import { grown, strokeBox } from './paint-raster.ts'
import type { Box, PaintRaster, PaintScale } from './paint-raster.ts'
import { CHANNELS } from './raw-pixels.ts'
import { smudge } from './smudge.ts'
import { strokeSvg } from './stroke-svg.ts'
import type { LaidStroke } from './stroke-svg.ts'

export type { PaintRaster, PaintScale } from './paint-raster.ts'

/** Strokes are drawn in groups of this many; the painting after each group is kept as a checkpoint (decision 16 of the painting to-do). */
export const CHECKPOINT_EVERY = 16

/** A stroke with the digest of everything painted up to it, which names a checkpoint by content. */
export interface PaintStroke {
  stroke: Stroke
  digest: string
}

/** Where checkpoints are kept: only a cache, so a missing or unreadable one is drawn again. */
export interface PaintCheckpoints {
  read(key: string): Promise<PaintRaster | undefined>
  write(key: string, raster: PaintRaster): Promise<void>
}

/** A raster on the way through a group, and whether its pixels belong to this drawing, so a smudge may change them in place. */
interface Drawn {
  raster: PaintRaster | undefined
  owned: boolean
}

function overlaps(a: Box, raster: PaintRaster): boolean {
  return (
    a.left < raster.left + raster.image.width &&
    a.right > raster.left &&
    a.top < raster.top + raster.image.height &&
    a.bottom > raster.top
  )
}

/** Lays a run of paint and eraser strokes onto the raster in one pass, each as its own layer: paint over what is there, the eraser taking it away. Paint grows the raster to reach where it goes. */
async function layDown(
  { raster, owned }: Drawn,
  run: ReadonlyArray<LaidStroke>,
  scale: PaintScale,
): Promise<Drawn> {
  let next = raster
  let ownsNext = owned
  const placed: Array<{ stroke: LaidStroke; box: Box }> = []
  for (const stroke of run) {
    const box = strokeBox(stroke, scale)
    if (box === undefined) continue
    if (stroke.tool === 'paint') {
      const larger = grown(next, box)
      if (larger !== next) ownsNext = true
      next = larger
    }
    placed.push({ stroke, box })
  }
  if (next === undefined) return { raster: undefined, owned: false }
  const target = next
  const overlays: OverlayOptions[] = []
  for (const { stroke, box } of placed) {
    const left = Math.max(box.left, target.left)
    const top = Math.max(box.top, target.top)
    const right = Math.min(box.right, target.left + target.image.width)
    const bottom = Math.min(box.bottom, target.top + target.image.height)
    if (right <= left || bottom <= top) continue
    const blend: Blend = stroke.tool === 'eraser' ? 'dest-out' : 'over'
    overlays.push({
      input: Buffer.from(
        strokeSvg(stroke, { left, top, right, bottom }, scale),
      ),
      left: left - target.left,
      top: top - target.top,
      blend,
    })
  }
  if (overlays.length === 0) return { raster: target, owned: ownsNext }
  const { width, height } = target.image
  const { data, info } = await sharp(target.image.data, {
    raw: { width, height, channels: CHANNELS },
  })
    .composite(overlays)
    .raw()
    .toBuffer({ resolveWithObject: true })
  return {
    raster: {
      image: { data, width: info.width, height: info.height },
      left: target.left,
      top: target.top,
    },
    owned: true,
  }
}

/** Smudges the raster, growing it to reach where the smudge drags colour; a raster that is not this drawing's own is copied first, so a base or a checkpoint is never changed. Nothing to smudge where nothing is painted. */
function smudgeOnto(
  { raster, owned }: Drawn,
  stroke: SmudgeStroke,
  scale: PaintScale,
): Drawn {
  const box = strokeBox(stroke, scale)
  if (raster === undefined || box === undefined || !overlaps(box, raster))
    return { raster, owned }
  let target = grown(raster, box)
  if (target === raster && !owned) {
    target = {
      ...raster,
      image: { ...raster.image, data: Buffer.from(raster.image.data) },
    }
  }
  smudge(target, stroke, scale)
  return { raster: target, owned: true }
}

/** Draws a group of strokes onto the raster in the order they were made: runs of paint and eraser strokes in one pass each, a smudge on the pixels as they are when it comes. */
async function drawGroup(
  raster: PaintRaster | undefined,
  group: ReadonlyArray<PaintStroke>,
  scale: PaintScale,
): Promise<PaintRaster | undefined> {
  let drawn: Drawn = { raster, owned: false }
  let run: LaidStroke[] = []
  for (const { stroke } of group) {
    if (stroke.tool !== 'smudge') {
      run.push(stroke)
      continue
    }
    if (run.length > 0) drawn = await layDown(drawn, run, scale)
    run = []
    drawn = smudgeOnto(drawn, stroke, scale)
  }
  if (run.length > 0) drawn = await layDown(drawn, run, scale)
  return drawn.raster
}

/** What a painting is drawn on, before its first stroke: the layer's image, sized and placed, by content and place. Empty when it starts blank. */
function baseIdentity(base: PaintRaster | undefined): string {
  if (base === undefined) return ''
  const { image, left, top } = base
  return createHash('sha256')
    .update(`${image.width}x${image.height}+${left}+${top}:`)
    .update(image.data)
    .digest('hex')
}

/** The name of the checkpoint after `stroke` at `scale` on the base named `base`: everything painted up to it, by content, the scale, and what it was painted on. */
export function checkpointKey(
  stroke: PaintStroke,
  scale: PaintScale,
  base: string,
): string {
  return createHash('sha256')
    .update(`${stroke.digest}@${scale.x}x${scale.y}/${base}`)
    .digest('hex')
}

/** The newest checkpoint kept for the painting, and how many strokes it covers; none when no checkpoint is kept. */
async function latestCheckpoint(
  strokes: ReadonlyArray<PaintStroke>,
  scale: PaintScale,
  checkpoints: PaintCheckpoints,
  base: string,
): Promise<{ raster: PaintRaster | undefined; done: number }> {
  for (
    let done = Math.floor(strokes.length / CHECKPOINT_EVERY) * CHECKPOINT_EVERY;
    done > 0;
    done -= CHECKPOINT_EVERY
  ) {
    const last = strokes[done - 1]
    if (last === undefined) continue
    const raster = await checkpoints.read(checkpointKey(last, scale, base))
    if (raster !== undefined) return { raster, done }
  }
  return { raster: undefined, done: 0 }
}

/** How a painting is drawn: where its checkpoints are kept, and what it is painted on. */
export interface PaintOptions {
  checkpoints?: PaintCheckpoints
  /** The layer's image, sized and placed, which the strokes act on as on paint: the eraser takes its pixels away too. Never changed. */
  base?: PaintRaster
}

/**
 * Draws a painting at `scale` (the layer's own size to the size it is drawn
 * at), its strokes in the order they were made, in groups of
 * `CHECKPOINT_EVERY`, on the base when there is one. It starts from the
 * newest checkpoint kept, and keeps one after every whole group, so a new
 * stroke is drawn on the latest checkpoint rather than replayed from the
 * start; since groups always start at the same strokes, and a checkpoint is
 * named by the base too, a checkpoint gives exactly the picture replaying
 * would. Undefined when nothing is painted and there is no base.
 */
export async function renderPainting(
  strokes: ReadonlyArray<PaintStroke>,
  scale: PaintScale,
  { checkpoints, base }: PaintOptions = {},
): Promise<PaintRaster | undefined> {
  const baseName = checkpoints === undefined ? '' : baseIdentity(base)
  const latest =
    checkpoints === undefined
      ? { raster: undefined, done: 0 }
      : await latestCheckpoint(strokes, scale, checkpoints, baseName)
  let raster = latest.raster ?? base
  let done = latest.done
  while (done < strokes.length) {
    const end = Math.min(done + CHECKPOINT_EVERY, strokes.length)
    raster = await drawGroup(raster, strokes.slice(done, end), scale)
    const last = strokes[end - 1]
    if (
      end % CHECKPOINT_EVERY === 0 &&
      raster !== undefined &&
      last !== undefined
    ) {
      await checkpoints?.write(checkpointKey(last, scale, baseName), raster)
    }
    done = end
  }
  return raster
}
