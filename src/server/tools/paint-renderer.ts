import { createHash } from 'node:crypto'

import sharp from 'sharp'
import type { Blend, OverlayOptions } from 'sharp'

import { NO_MASK_INPUTS, areaOverlay } from '@/features/painting/area-paint'
import { appliedMaskScale } from '@/features/masks/applied-mask'
import { MaskInputError } from '@/features/masks/mask-coverage'
import type { MaskInputs, MaskPixels } from '@/features/masks/mask-coverage'
import { isAreaStroke } from '@/features/painting/stroke'
import type {
  AppliedMask,
  AreaStroke,
  SmudgeStroke,
  Stroke,
} from '@/features/painting/stroke'
import { shiftedBox, sourceOffset } from '@/features/painting/sampled-strokes'
import type { SampledStroke } from '@/features/painting/sampled-strokes'
import type { PaintStroke } from '@/features/pipeline/plan/plan-steps'

import { CHECKPOINT_EVERY } from '@/features/painting/stroke-groups'
import { selectionCoverage } from '@/features/painting/selection-coverage'
import { loadedMaskInputs } from './loaded-mask-inputs.ts'
import type { Selection } from '@/features/painting/selection'
import { intersectBoxes, strokeBox } from '@/features/painting/stroke-geometry'
import type { Box, PaintScale } from '@/features/painting/stroke-geometry'

import { clone } from './clone.ts'
import { heal } from './heal.ts'
import { grown } from './paint-raster.ts'
import type { PaintRaster } from './paint-raster.ts'
import {
  premultipliedArea,
  rasterBox,
  writePremultiplied,
} from './premultiplied-area.ts'
import { CHANNELS, decode } from './raw-pixels.ts'
import { BYTE_MAX } from '@/lib/numbers'
import { smudge } from './smudge.ts'
import { strokeSvg } from './stroke-svg.ts'
import type { LaidStroke } from './stroke-svg.ts'

export type { PaintRaster } from './paint-raster.ts'

export type { PaintStroke } from '@/features/pipeline/plan/plan-steps'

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

/** A stroke laid in a run: paint, the eraser, or an area stroke. */
type RunStroke = LaidStroke | AreaStroke

/** One stroke of a run as the overlay libvips composites. */
function runOverlay(
  stroke: RunStroke,
  box: Box,
  scale: PaintScale,
  target: PaintRaster,
  inputs: MaskInputs,
): OverlayOptions {
  const place = { left: box.left - target.left, top: box.top - target.top }
  if (isAreaStroke(stroke)) {
    return {
      input: Buffer.from(areaOverlay(stroke, scale, box, inputs).buffer),
      raw: {
        width: box.right - box.left,
        height: box.bottom - box.top,
        channels: CHANNELS,
      },
      ...place,
      blend: stroke.tool === 'clear' ? 'dest-out' : 'over',
    }
  }
  const blend: Blend = stroke.tool === 'eraser' ? 'dest-out' : 'over'
  return { input: Buffer.from(strokeSvg(stroke, box, scale)), ...place, blend }
}

/** Lays a run of paint, eraser and area strokes onto the raster in one pass, each as its own layer: paint and area strokes over what is there, the eraser taking it away. Paint and area strokes grow the raster to reach where they go. */
async function layDown(
  { raster, owned }: Drawn,
  run: ReadonlyArray<RunStroke>,
  scale: PaintScale,
  inputs: MaskInputs = NO_MASK_INPUTS,
): Promise<Drawn> {
  let next = raster
  let ownsNext = owned
  const placed: Array<{ stroke: RunStroke; box: Box }> = []
  for (const stroke of run) {
    const box = strokeBox(stroke, scale)
    if (box === undefined) continue
    if (stroke.tool !== 'eraser' && stroke.tool !== 'clear') {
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
    overlays.push(
      runOverlay(stroke, { left, top, right, bottom }, scale, target, inputs),
    )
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
  const larger = grown(raster, box)
  const target = ownRaster(larger, owned || larger !== raster)
  smudge(target, stroke, scale)
  return { raster: target, owned: true }
}

/** The raster as a drawing may change it in place: copied first when it is not this drawing's own. */
function ownRaster(raster: PaintRaster, owned: boolean): PaintRaster {
  if (owned) return raster
  return {
    ...raster,
    image: { ...raster.image, data: Buffer.from(raster.image.data) },
  }
}

/** Clones or heals the raster. It grows to the stroke's box when its source is on the raster, since then it has pixels to copy there; otherwise it copies only transparency onto what the raster already covers. Nothing to copy where nothing is painted. */
async function sampleOnto(
  { raster, owned }: Drawn,
  stroke: SampledStroke,
  scale: PaintScale,
): Promise<Drawn> {
  const box = strokeBox(stroke, scale)
  if (raster === undefined || box === undefined) return { raster, owned }
  const source = shiftedBox(box, sourceOffset(stroke, scale))
  const copies = overlaps(source, raster)
  if (!copies && !overlaps(box, raster)) return { raster, owned }
  const larger = copies ? grown(raster, box) : raster
  const target = ownRaster(larger, owned || larger !== raster)
  if (stroke.tool === 'clone') await clone(target, stroke, scale)
  else await heal(target, stroke, scale)
  return { raster: target, owned: true }
}

/** Draws one stroke onto the raster on its own: paint, the eraser or an area stroke laid down, a smudge, clone or heal on the pixels as they are. */
async function drawAlone(
  drawn: Drawn,
  stroke: Stroke,
  scale: PaintScale,
): Promise<Drawn> {
  if (
    stroke.tool === 'paint' ||
    stroke.tool === 'eraser' ||
    isAreaStroke(stroke)
  )
    return layDown(drawn, [stroke], scale)
  if (stroke.tool === 'smudge') return smudgeOnto(drawn, stroke, scale)
  return sampleOnto(drawn, stroke, scale)
}

/** Draws a stroke made under a selection (painting decision 41): drawn on its own onto a copy, then blended with the pixels before it by how much the selection covers each one, in premultiplied colour as the engines mix it. */
async function drawSelected(
  before: Drawn,
  paint: PaintStroke,
  selection: Selection,
  scale: PaintScale,
): Promise<Drawn> {
  const { stroke } = paint
  const inputsOf = await loadedMaskInputs(
    selection.steps,
    scale,
    (sourceId) => paint.maskImages?.[sourceId],
  )
  const after = await drawAlone({ ...before, owned: false }, stroke, scale)
  const box = strokeBox(stroke, scale)
  if (
    after.raster === undefined ||
    after.raster === before.raster ||
    box === undefined
  )
    return after.raster === before.raster ? before : after
  const area = intersectBoxes(box, rasterBox(after.raster))
  if (area === undefined) return after
  const mask = selectionCoverage(selection, stroke.clip, scale, area, inputsOf)
  mixBySelection(before.raster, after.raster, area, mask)
  return after
}

/** Puts back the pixels before a stroke where the selection does not cover them, mixing in between where it covers them in part. */
function mixBySelection(
  before: PaintRaster | undefined,
  after: PaintRaster,
  area: Box,
  mask: Uint8Array,
): void {
  const width = area.right - area.left
  const old = before === undefined ? undefined : premultipliedArea(before, area)
  const next = premultipliedArea(after, area)
  const { data, width: rasterWidth } = after.image
  for (let y = area.top; y < area.bottom; y += 1) {
    for (let x = area.left; x < area.right; x += 1) {
      const at = (y - area.top) * width + x - area.left
      const share = (mask[at] ?? 0) / BYTE_MAX
      if (share === 1) continue
      const from = at * CHANNELS
      const mixed: [number, number, number, number] = [0, 0, 0, 0]
      for (let channel = 0; channel < CHANNELS; channel += 1) {
        const was = old?.data[from + channel] ?? 0
        const now = next.data[from + channel] ?? 0
        mixed[channel] = was + (now - was) * share
      }
      const to = ((y - after.top) * rasterWidth + x - after.left) * CHANNELS
      writePremultiplied(data, to, mixed)
    }
  }
}

/** Draws a group of strokes onto the raster in the order they were made: runs of paint and eraser strokes in one pass each, a fill, gradient or bucket fill in a pass of its own as the engines draw it, a smudge, clone or heal on the pixels as they are when it comes. */
async function drawGroup(
  raster: PaintRaster | undefined,
  group: ReadonlyArray<PaintStroke>,
  scale: PaintScale,
): Promise<PaintRaster | undefined> {
  let drawn: Drawn = { raster, owned: false }
  let run: LaidStroke[] = []
  for (const paint of group) {
    const { stroke } = paint
    if (stroke.tool === 'clear' && stroke.mask !== undefined) {
      if (run.length > 0) drawn = await layDown(drawn, run, scale)
      run = []
      const inputs = await appliedMaskInputs(paint, stroke.mask, scale)
      drawn = await layDown(drawn, [stroke], scale, inputs)
      continue
    }
    if (
      stroke.selection === undefined &&
      (stroke.tool === 'paint' || stroke.tool === 'eraser')
    ) {
      run.push(stroke)
      continue
    }
    if (run.length > 0) drawn = await layDown(drawn, run, scale)
    run = []
    drawn =
      stroke.selection === undefined
        ? await drawAlone(drawn, stroke, scale)
        : await drawSelected(drawn, paint, stroke.selection, scale)
  }
  if (run.length > 0) drawn = await layDown(drawn, run, scale)
  return drawn.raster
}

/** What an applied mask reads (masks decision 15): its library images, decoded from the files the plan gave the stroke, and its painting drawn at the scale the mask is worked out at. */
async function appliedMaskInputs(
  paint: PaintStroke,
  applied: AppliedMask,
  scale: PaintScale,
): Promise<MaskInputs> {
  const images = new Map<string, MaskPixels>()
  for (const step of applied.mask.steps) {
    if (step.op !== 'image' || images.has(step.image.sourceId)) continue
    const file = paint.maskImages?.[step.image.sourceId]
    if (file === undefined)
      throw new MaskInputError(
        `The mask's image ${step.image.sourceId} is no longer available.`,
      )
    images.set(step.image.sourceId, await decode(file))
  }
  const inputs: MaskInputs = {
    images,
    loaded: await loadedMaskInputs(
      applied.mask.steps,
      appliedMaskScale(applied, scale),
      (sourceId) => paint.maskImages?.[sourceId],
    ),
  }
  if (!applied.mask.steps.some((step) => step.op === 'painting')) return inputs
  const strokes: PaintStroke[] = []
  for (const stroke of applied.painting ?? [])
    strokes.push({ stroke, digest: '' })
  const raster = await renderPainting(strokes, appliedMaskScale(applied, scale))
  inputs.painting =
    raster === undefined
      ? { left: 0, top: 0, width: 0, height: 0, data: new Uint8Array() }
      : { left: raster.left, top: raster.top, ...raster.image }
  return inputs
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
