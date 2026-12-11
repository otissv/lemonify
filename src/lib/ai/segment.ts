/**
 * The pixel work around a promptable segmentation model such as SAM 2 (AI
 * tools decisions 12 to 15), shared by the server's engine and the
 * browser's, so both select the same from the same clicks. The picture is
 * scaled so its longest side is the model's size, keeping its proportions,
 * laid in the top left corner and padded with zeros; points and boxes are
 * scaled the same way; and the mask the model scores best is scaled back to
 * the picture's size as greys.
 */
import type { ClickPrompt } from '@/features/ai/click-prompt'

import { channelAt, tapsFor } from './matte.ts'

const RGBA = 4
const CHANNELS = 3
const BYTE_MAX = 255
const HALF = 0.5
const ADD_LABEL = 1n
const LEAVE_OUT_LABEL = 0n

type Pixels = Uint8Array | Uint8ClampedArray

/** What the image encoder takes: a square of `size`, normalised per channel. */
export interface SegmentSpec {
  size: number
  mean: readonly [number, number, number]
  std: readonly [number, number, number]
}

/** How much the picture is scaled to fit the model's square. */
export function segmentScale(
  width: number,
  height: number,
  size: number,
): number {
  return size / Math.max(width, height)
}

/** The picture as the encoder's input: RGB planes of the model's square, the picture scaled into its top left corner, the rest zero. */
export function segmentInput(
  pixels: Pixels,
  width: number,
  height: number,
  spec: SegmentSpec,
): Float32Array {
  const { size, mean, std } = spec
  const scale = segmentScale(width, height, size)
  const inWidth = Math.min(size, Math.round(width * scale))
  const inHeight = Math.min(size, Math.round(height * scale))
  const plane = size * size
  const tensor = new Float32Array(CHANNELS * plane)
  const columns = tapsFor(inWidth, width)
  const rows = tapsFor(inHeight, height)
  for (let y = 0; y < inHeight; y += 1) {
    const top = (rows.low[y] ?? 0) * width
    const bottom = (rows.high[y] ?? 0) * width
    const down = rows.weight[y] ?? 0
    for (let x = 0; x < inWidth; x += 1) {
      const left = columns.low[x] ?? 0
      const right = columns.high[x] ?? 0
      const across = columns.weight[x] ?? 0
      for (let channel = 0; channel < CHANNELS; channel += 1) {
        const upper =
          channelAt(pixels, (top + left) * RGBA, channel) * (1 - across) +
          channelAt(pixels, (top + right) * RGBA, channel) * across
        const lower =
          channelAt(pixels, (bottom + left) * RGBA, channel) * (1 - across) +
          channelAt(pixels, (bottom + right) * RGBA, channel) * across
        const value = upper * (1 - down) + lower * down
        tensor[channel * plane + y * size + x] =
          (value - (mean[channel] ?? 0)) / (std[channel] ?? 1)
      }
    }
  }
  return tensor
}

/** The clicks and box as the decoder takes them, in the model's square. */
export interface SegmentPromptTensors {
  /** x, y of each point. */
  points: Float32Array
  /** 1 for a point that adds, 0 for one that leaves out. */
  labels: BigInt64Array
  count: number
  /** left, top, right, bottom, or undefined when no box was dragged. */
  box: Float32Array | undefined
}

export function segmentPrompt(
  prompt: Pick<ClickPrompt, 'points' | 'box'>,
  width: number,
  height: number,
  size: number,
): SegmentPromptTensors {
  const scale = segmentScale(width, height, size)
  const count = prompt.points.length
  const points = new Float32Array(count * 2)
  const labels = new BigInt64Array(count)
  for (const [index, point] of prompt.points.entries()) {
    points[index * 2] = point.x * scale
    points[index * 2 + 1] = point.y * scale
    labels[index] = point.include ? ADD_LABEL : LEAVE_OUT_LABEL
  }
  const { box } = prompt
  return {
    points,
    labels,
    count,
    box:
      box === undefined
        ? undefined
        : Float32Array.of(
            box.left * scale,
            box.top * scale,
            (box.left + box.width) * scale,
            (box.top + box.height) * scale,
          ),
  }
}

/** The decoder's answer: `count` mask logits of `width` × `height` over the model's square, and a score for each. */
export interface SegmentMasks {
  masks: Float32Array
  scores: Float32Array
  count: number
  width: number
  height: number
}

function bestMask({ scores, count }: SegmentMasks): number {
  let best = 0
  for (let index = 1; index < count; index += 1)
    if ((scores[index] ?? 0) > (scores[best] ?? 0)) best = index
  return best
}

function sigmoid(value: number): number {
  return 1 / (1 + Math.exp(-value))
}

/** The mask's logit at a point of it, blended from the four around it. */
function sampleMask(
  mask: Float32Array,
  width: number,
  height: number,
  at: { x: number; y: number },
): number {
  const x = Math.min(Math.max(at.x, 0), width - 1)
  const y = Math.min(Math.max(at.y, 0), height - 1)
  const left = Math.floor(x)
  const top = Math.floor(y)
  const right = Math.min(left + 1, width - 1)
  const bottom = Math.min(top + 1, height - 1)
  const across = x - left
  const down = y - top
  const upper =
    (mask[top * width + left] ?? 0) * (1 - across) +
    (mask[top * width + right] ?? 0) * across
  const lower =
    (mask[bottom * width + left] ?? 0) * (1 - across) +
    (mask[bottom * width + right] ?? 0) * across
  return upper * (1 - down) + lower * down
}

/**
 * The mask the model scores best as greys (0-255) of the picture's size,
 * scaled bilinearly from the part of the model's square the picture covers,
 * times the picture's own opacity, so what is transparent is never selected.
 */
export function segmentGreys(
  answer: SegmentMasks,
  pixels: Pixels,
  width: number,
  height: number,
  spec: Pick<SegmentSpec, 'size'>,
): Uint8Array<ArrayBuffer> {
  const plane = answer.width * answer.height
  if (answer.count < 1 || answer.masks.length !== plane * answer.count)
    throw new RangeError('The model gave masks of an unexpected size.')
  const best = bestMask(answer)
  const mask = answer.masks.subarray(best * plane, (best + 1) * plane)
  const scale = segmentScale(width, height, spec.size)
  const across = (scale * answer.width) / spec.size
  const down = (scale * answer.height) / spec.size
  const greys = new Uint8Array(width * height)
  for (let y = 0; y < height; y += 1) {
    for (let x = 0; x < width; x += 1) {
      const value = sampleMask(mask, answer.width, answer.height, {
        x: (x + HALF) * across - HALF,
        y: (y + HALF) * down - HALF,
      })
      const index = y * width + x
      const alpha = (pixels[index * RGBA + CHANNELS] ?? 0) / BYTE_MAX
      greys[index] = Math.round(sigmoid(value) * alpha * BYTE_MAX)
    }
  }
  return greys
}
