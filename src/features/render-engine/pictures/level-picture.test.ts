import { describe, expect, it } from 'vitest'

import {
  areaName,
  checkArea,
  intersectAreas,
  levelScale,
  levelSize,
  moveArea,
  wholeArea,
} from '@/features/render-engine/pictures/level-picture'
import { RenderPlanError } from '@/features/render-engine/render-engine-errors'

describe('pictures drawn at a level (decision 27 of the browser preview to-do)', () => {
  it('halves the picture at each level, rounding up, as its tile pyramid does', () => {
    expect(levelScale(0)).toBe(1)
    expect(levelScale(3)).toBe(1 / 8)
    expect(levelSize({ width: 1301, height: 777 }, 0)).toEqual({
      width: 1301,
      height: 777,
    })
    expect(levelSize({ width: 1301, height: 777 }, 2)).toEqual({
      width: 326,
      height: 195,
    })
  })

  it('finds where two areas overlap, and nothing when they only touch', () => {
    const area = { left: 10, top: 10, width: 20, height: 20 }
    expect(
      intersectAreas(area, { left: 25, top: 0, width: 20, height: 15 }),
    ).toEqual({ left: 25, top: 10, width: 5, height: 5 })
    expect(
      intersectAreas(area, { left: 30, top: 10, width: 5, height: 5 }),
    ).toBeUndefined()
  })

  it('moves an area and names it by where it is and its size', () => {
    const area = { left: 10, top: 20, width: 3, height: 4 }
    expect(moveArea(area, { left: -10, top: 5 })).toEqual({
      left: 0,
      top: 25,
      width: 3,
      height: 4,
    })
    expect(areaName(area)).toBe('10,20,3x4')
    expect(wholeArea({ width: 3, height: 4 })).toEqual({
      left: 0,
      top: 0,
      width: 3,
      height: 4,
    })
  })

  it('refuses an area that is not whole pixels inside the picture', () => {
    const size = { width: 10, height: 10 }
    checkArea(size, { left: 0, top: 0, width: 10, height: 10 })
    for (const area of [
      { left: -1, top: 0, width: 5, height: 5 },
      { left: 6, top: 0, width: 5, height: 5 },
      { left: 0, top: 0, width: 0, height: 5 },
      { left: 0.5, top: 0, width: 5, height: 5 },
    ]) {
      expect(() => checkArea(size, area)).toThrow(RenderPlanError)
    }
  })
})
