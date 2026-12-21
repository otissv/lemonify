import { describe, expect, it } from 'vitest'

import { textReadingManifest } from '@/lib/ai/text-reading-catalogue'

import {
  decodeLine,
  findLines,
  keepsLine,
  orderLines,
  toPlanes,
} from './text-lines.ts'

const detector = textReadingManifest().detector

/** A map of how likely each pixel is text, with the given rectangles filled at `value`. */
function probabilities(
  width: number,
  height: number,
  rectangles: ReadonlyArray<[number, number, number, number, number]>,
): Float32Array {
  const map = new Float32Array(width * height)
  for (const [left, top, w, h, value] of rectangles)
    for (let y = top; y < top + h; y += 1)
      for (let x = left; x < left + w; x += 1) map[y * width + x] = value
  return map
}

describe('findLines (AI tools decision 92)', () => {
  it('finds each block of likely text as one line, grown past its pixels as PaddleOCR does', () => {
    const map = probabilities(100, 40, [
      [10, 5, 40, 6, 0.9],
      [10, 25, 60, 8, 0.8],
    ])
    const lines = findLines(map, 100, 40, detector)
    expect(lines).toHaveLength(2)
    const [first] = lines
    const grow = (40 * 6 * 1.5) / (2 * (40 + 6))
    expect(first?.left).toBeCloseTo(10 - grow, 5)
    expect(first?.top).toBeCloseTo(5 - grow, 5)
    expect(first?.width).toBeCloseTo(40 + 2 * grow, 5)
    expect(first?.height).toBeCloseTo(6 + 2 * grow, 5)
  })

  it('leaves out specks, faint blocks and pixels below the threshold', () => {
    const map = probabilities(100, 40, [
      [5, 5, 2, 2, 0.9],
      [20, 5, 30, 6, 0.5],
      [20, 20, 30, 6, 0.2],
    ])
    expect(findLines(map, 100, 40, detector)).toEqual([])
  })

  it('keeps two blocks apart when they do not touch', () => {
    const map = probabilities(60, 10, [
      [2, 2, 20, 5, 0.9],
      [25, 2, 20, 5, 0.9],
    ])
    expect(findLines(map, 60, 10, detector)).toHaveLength(2)
  })
})

describe('orderLines', () => {
  it('reads top to bottom, and left to right along a row', () => {
    const at = (left: number, top: number) => ({
      left,
      top,
      width: 10,
      height: 8,
    })
    const ordered = orderLines([at(50, 41), at(0, 80), at(0, 40), at(5, 0)])
    expect(ordered).toEqual([at(5, 0), at(0, 40), at(50, 41), at(0, 80)])
  })
})

describe('decodeLine', () => {
  const characters = ['', 'a', 'b', ' ']

  function scores(
    best: ReadonlyArray<number>,
    confidence = 0.97,
  ): Float32Array {
    const values = new Float32Array(best.length * characters.length)
    for (const [step, index] of best.entries()) {
      values.fill(
        (1 - confidence) / (characters.length - 1),
        step * 4,
        step * 4 + 4,
      )
      values[step * 4 + index] = confidence
    }
    return values
  }

  it('reads each character once, joining repeats and dropping blanks, as CTC is read', () => {
    const line = decodeLine(scores([1, 1, 0, 1, 2, 2, 3, 2]), characters)
    expect(line.text).toBe('aab b')
    expect(line.confidence).toBeCloseTo(0.97, 5)
  })

  it('reads nothing from blanks only', () => {
    expect(decodeLine(scores([0, 0, 0]), characters).text).toBe('')
  })
})

describe('keepsLine', () => {
  it('keeps a confident line with a letter or digit in it, in any script', () => {
    expect(keepsLine({ text: 'NO PARKING', confidence: 0.99 }, 0.93)).toBe(true)
    expect(keepsLine({ text: 'Łódź', confidence: 0.96 }, 0.93)).toBe(true)
    expect(keepsLine({ text: '8.85', confidence: 1 }, 0.93)).toBe(true)
  })

  it('leaves out an unsure line, and one of only marks', () => {
    expect(keepsLine({ text: 'ENZDHDMANT', confidence: 0.7 }, 0.93)).toBe(false)
    expect(keepsLine({ text: '■', confidence: 0.96 }, 0.93)).toBe(false)
    expect(keepsLine({ text: '', confidence: 1 }, 0.93)).toBe(false)
  })
})

describe('toPlanes', () => {
  it('lays RGB pixels out as blue, green and red planes, scaled and normalised', () => {
    const rgb = Buffer.from([255, 0, 51, 0, 255, 102])
    const planes = toPlanes(rgb, 2, 1, [0.5, 0, 0], [0.5, 1, 1])
    expect([...planes].map((value) => Math.round(value * 100) / 100)).toEqual([
      -0.6, -0.2, 0, 1, 1, 0,
    ])
  })
})
