import { describe, expect, it } from 'vitest'

import type { Dab } from '@/features/painting/dabs'
import { numbersKey } from '@/features/render-engine/passes/node-key'
import {
  dabsLine,
  dabsName,
  PlacedDabs,
} from '@/features/render-engine/versions/placed-dabs'

const PLACE = {
  scale: { x: 1, y: 1 },
  area: { left: 100, top: 100, right: 200, bottom: 200 },
}

describe('the dabs of a growing list that reach one part of the painting', () => {
  it('places each dab of the list that reaches the part in its pixels, and leaves out those that do not', () => {
    const placed = new PlacedDabs(
      [
        [150, 120, 5],
        [10, 10, 5],
        [105, 199, 3],
      ],
      PLACE,
    )
    expect([...placed.settled()]).toEqual([50, 20, 5, 5, 5, 99, 3, 3])
  })

  it('places the dabs after the list apart, for one change only, the same way', () => {
    const placed = new PlacedDabs([[150, 150, 2]], PLACE)
    expect([
      ...placed.rest([
        [160, 150, 2],
        [10, 10, 2],
      ]),
    ]).toEqual([60, 50, 2, 2])
    expect([...placed.rest([])]).toEqual([])
    expect([...placed.settled()]).toEqual([50, 50, 2, 2])
  })

  it('places the dabs added to the list since it was last asked', () => {
    const source: Dab[] = [[150, 150, 2]]
    const placed = new PlacedDabs(source, PLACE)
    expect([...placed.settled()]).toEqual([50, 50, 2, 2])
    source.push([170, 150, 2])
    expect([...placed.settled()]).toEqual([50, 50, 2, 2, 70, 50, 2, 2])
  })

  it('gives the very same numbers again when nothing new reaches the part, so a part far from the pen costs nothing', () => {
    const source: Dab[] = [[150, 150, 2]]
    const placed = new PlacedDabs(source, PLACE)
    const first = placed.settled()
    source.push([10, 10, 2])
    expect(placed.settled()).toBe(first)
    source.push([150, 160, 2])
    const grown = placed.settled()
    expect(grown).not.toBe(first)
    expect([...grown]).toEqual([50, 50, 2, 2, 50, 60, 2, 2])
  })

  it('never changes numbers it gave, however the list grows past the room it had', () => {
    const source: Dab[] = [[150, 150, 1]]
    const placed = new PlacedDabs(source, PLACE)
    const first = placed.settled()
    for (let index = 0; index < 300; index += 1) {
      source.push([100 + (index % 100), 150, 1])
    }
    const grown = placed.settled()
    expect([...first]).toEqual([50, 50, 1, 1])
    expect(grown).toHaveLength(301 * 4)
    expect([...grown.slice(-4)]).toEqual([99, 50, 1, 1])
  })

  it('names the numbers it gives as numbersKey does, worked out as they grow', () => {
    const source: Dab[] = [[150, 150, 2]]
    const placed = new PlacedDabs(source, PLACE)
    const first = placed.settled()
    expect(dabsName(first)).toBe(numbersKey(first.slice()))
    source.push([160, 160, 2])
    const grown = placed.settled()
    expect(dabsName(grown)).toBe(numbersKey(grown.slice()))
  })

  it('names any other numbers by what they are', () => {
    const numbers = new Float32Array([1, 2, 3, 4])
    expect(dabsName(numbers)).toBe(numbersKey(numbers))
  })

  it('says which growing list numbers it gave belong to, the same as the list grows and another for another list', () => {
    const source: Dab[] = [[150, 150, 2]]
    const placed = new PlacedDabs(source, PLACE)
    const first = placed.settled()
    source.push([160, 160, 2])
    expect(dabsLine(placed.settled())).toBe(dabsLine(first))
    const other = new PlacedDabs([[150, 150, 2]], PLACE).settled()
    expect(dabsLine(other)).not.toBe(dabsLine(first))
  })

  it('takes numbers it did not give for a list of their own, named by what they are', () => {
    const numbers = new Float32Array([1, 2, 3, 4])
    expect(dabsLine(numbers)).toBe(numbersKey(numbers))
  })
})
