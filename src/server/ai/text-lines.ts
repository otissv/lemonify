import type { TextReadingManifest } from '@/lib/ai/text-reading-catalogue'

const RGB = 3
/** Rows whose tops are closer than this share a row when lines are put in reading order. */
const SAME_ROW = 10
const LETTER_OR_DIGIT = /[\p{L}\p{N}]/u

/** A line of text in a picture, in its pixels. */
export type LineBox = {
  left: number
  top: number
  width: number
  height: number
}

/** What a line was read as, and how sure the reader was: the mean over its steps of the likeliest character's score. */
export type ReadLine = { text: string; confidence: number }

type Detector = TextReadingManifest['detector']

/**
 * The lines of text in the text finder's map of how likely each pixel is
 * text, as PaddleOCR finds them: each connected block of pixels above
 * `threshold`, kept when it is large and likely enough, and grown past its
 * pixels by its area over its perimeter times `unclipRatio`. Boxes are
 * upright; the size is the map's.
 */
export function findLines(
  map: Float32Array,
  width: number,
  height: number,
  detector: Detector,
): LineBox[] {
  const seen = new Uint8Array(width * height)
  const stack = new Int32Array(width * height)
  const lines: LineBox[] = []
  for (let start = 0; start < map.length; start += 1) {
    if (seen[start] === 1 || (map[start] ?? 0) <= detector.threshold) continue
    seen[start] = 1
    stack[0] = start
    let size = 1
    let count = 0
    let sum = 0
    let left = width
    let top = height
    let right = 0
    let bottom = 0
    while (size > 0) {
      size -= 1
      const pixel = stack[size] ?? 0
      const x = pixel % width
      const y = (pixel - x) / width
      count += 1
      sum += map[pixel] ?? 0
      if (x < left) left = x
      if (x > right) right = x
      if (y < top) top = y
      if (y > bottom) bottom = y
      for (const next of [pixel - 1, pixel + 1, pixel - width, pixel + width]) {
        if (next < 0 || next >= map.length || seen[next] === 1) continue
        if (
          (next === pixel - 1 || next === pixel + 1) &&
          Math.floor(next / width) !== y
        )
          continue
        if ((map[next] ?? 0) <= detector.threshold) continue
        seen[next] = 1
        stack[size] = next
        size += 1
      }
    }
    const line = grownLine(left, top, right, bottom, count, sum, detector)
    if (line !== null) lines.push(line)
  }
  return lines
}

function grownLine(
  left: number,
  top: number,
  right: number,
  bottom: number,
  count: number,
  sum: number,
  detector: Detector,
): LineBox | null {
  if (count < detector.minArea || sum / count < detector.boxThreshold)
    return null
  const width = right - left + 1
  const height = bottom - top + 1
  const grow = (width * height * detector.unclipRatio) / (2 * (width + height))
  if (Math.min(width, height) + 2 * grow < 3) return null
  return {
    left: left - grow,
    top: top - grow,
    width: width + 2 * grow,
    height: height + 2 * grow,
  }
}

/** The lines in reading order: top to bottom, and left to right along a row. */
export function orderLines<Line extends LineBox>(
  lines: ReadonlyArray<Line>,
): Line[] {
  return [...lines].sort(
    (a, b) =>
      Math.round(a.top / SAME_ROW) - Math.round(b.top / SAME_ROW) ||
      a.left - b.left,
  )
}

/**
 * A line read from the reader's scores (`steps` rows of one score per
 * character, the blank first), as CTC is read: the likeliest character of
 * each step, repeats joined and blanks dropped.
 */
export function decodeLine(
  scores: Float32Array,
  characters: ReadonlyArray<string>,
): ReadLine {
  const classes = characters.length
  const steps = Math.floor(scores.length / classes)
  let text = ''
  let previous = -1
  let sure = 0
  for (let step = 0; step < steps; step += 1) {
    let best = 0
    let bestScore = Number.NEGATIVE_INFINITY
    for (let index = 0; index < classes; index += 1) {
      const score = scores[step * classes + index] ?? Number.NEGATIVE_INFINITY
      if (score > bestScore) {
        best = index
        bestScore = score
      }
    }
    sure += bestScore
    if (best !== previous && best !== 0) text += characters[best] ?? ''
    previous = best
  }
  return { text, confidence: steps === 0 ? 0 : sure / steps }
}

/** Whether a line is kept: read with at least `minConfidence` and holding a letter or digit, so noise and marks are left out. */
export function keepsLine(line: ReadLine, minConfidence: number): boolean {
  return line.confidence >= minConfidence && LETTER_OR_DIGIT.test(line.text)
}

/** RGB pixels as the PaddleOCR models take them: blue, green and red planes, scaled to 0-1 and normalised per plane. */
export function toPlanes(
  rgb: Uint8Array,
  width: number,
  height: number,
  mean: readonly [number, number, number],
  std: readonly [number, number, number],
): Float32Array {
  const plane = width * height
  const planes = new Float32Array(RGB * plane)
  for (let pixel = 0; pixel < plane; pixel += 1) {
    for (let channel = 0; channel < RGB; channel += 1) {
      const value = (rgb[pixel * RGB + (RGB - 1 - channel)] ?? 0) / 255
      planes[channel * plane + pixel] = (value - mean[channel]) / std[channel]
    }
  }
  return planes
}
