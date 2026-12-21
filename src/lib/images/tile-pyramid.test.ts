import { describe, expect, it } from 'vitest'

import {
  PYRAMID_CHANNELS,
  TILE_SIZE,
  TileAddressSchema,
  levelForDensity,
  levelGrid,
  overviewLevel,
  pyramidBytes,
  pyramidLevels,
  tileRegion,
  tileName,
  tilesOver,
} from '@/lib/images/tile-pyramid'

describe('the tile pyramid of a picture (decision 27 of the browser preview to-do)', () => {
  it('halves the picture, rounding up, until one tile holds it', () => {
    expect(pyramidLevels({ width: 1301, height: 777 })).toEqual([
      { width: 1301, height: 777, columns: 3, rows: 2, offset: 0 },
      { width: 651, height: 389, columns: 2, rows: 1, offset: 1301 * 777 * 4 },
      {
        width: 326,
        height: 195,
        columns: 1,
        rows: 1,
        offset: (1301 * 777 + 651 * 389) * 4,
      },
    ])
  })

  it('has one level for a picture one tile holds', () => {
    expect(pyramidLevels({ width: TILE_SIZE, height: 3 })).toEqual([
      { width: TILE_SIZE, height: 3, columns: 1, rows: 1, offset: 0 },
    ])
  })

  it('counts the bytes of every level, four channels a pixel', () => {
    expect(pyramidBytes({ width: 1301, height: 777 })).toBe(
      (1301 * 777 + 651 * 389 + 326 * 195) * PYRAMID_CHANNELS,
    )
  })

  it('gives each tile its part of the level, the last ones cut to the edge', () => {
    const [full] = pyramidLevels({ width: 1301, height: 777 })
    if (full === undefined) throw new Error('No level.')
    expect(tileRegion(full, 0, 0)).toEqual({
      left: 0,
      top: 0,
      width: 512,
      height: 512,
    })
    expect(tileRegion(full, 2, 1)).toEqual({
      left: 1024,
      top: 512,
      width: 277,
      height: 265,
    })
  })

  it('refuses a tile the level does not have', () => {
    const [full] = pyramidLevels({ width: 1301, height: 777 })
    if (full === undefined) throw new Error('No level.')
    expect(() => tileRegion(full, 3, 0)).toThrow(RangeError)
    expect(() => tileRegion(full, 0, -1)).toThrow(RangeError)
    expect(() => tileRegion(full, 0.5, 0)).toThrow(RangeError)
  })

  it('names the tiles that cover part of a level, clipped to it', () => {
    const [full] = pyramidLevels({ width: 1301, height: 777 })
    if (full === undefined) throw new Error('No level.')
    expect(
      tilesOver(full, { left: 500, top: -20, width: 600, height: 40 }),
    ).toEqual([
      { column: 0, row: 0 },
      { column: 1, row: 0 },
      { column: 2, row: 0 },
    ])
    expect(
      tilesOver(full, { left: 2000, top: 0, width: 10, height: 10 }),
    ).toEqual([])
  })

  it('picks the smallest level with at least as many pixels as the screen shows of the picture', () => {
    const size = { width: 8000, height: 6000 }
    expect(levelForDensity(size, 1)).toBe(0)
    expect(levelForDensity(size, 2)).toBe(0)
    expect(levelForDensity(size, 0.5)).toBe(1)
    expect(levelForDensity(size, 0.3)).toBe(1)
    expect(levelForDensity(size, 0.25)).toBe(2)
    expect(levelForDensity(size, 0.001)).toBe(pyramidLevels(size).length - 1)
  })

  it('names a tile by its level, column and row, and reads the name back', () => {
    const tile = { level: 2, column: 13, row: 0 }
    expect(tileName(tile)).toBe('2_13_0')
    expect(TileAddressSchema.parse(tileName(tile))).toEqual(tile)
  })

  it('refuses a tile name that is not three whole numbers', () => {
    for (const name of [
      '',
      '1_2',
      '1_2_3_4',
      '-1_0_0',
      '1.5_0_0',
      'a_b_c',
      '01_0_0',
      '1_2_3 ',
    ]) {
      expect(TileAddressSchema.safeParse(name).success, name).toBe(false)
    }
  })

  it('cuts any size into tiles from its top left corner', () => {
    expect(levelGrid({ width: 1025, height: 40 })).toEqual({
      width: 1025,
      height: 40,
      columns: 3,
      rows: 1,
      offset: 0,
    })
  })

  it('draws the whole picture small at the level one tile holds', () => {
    expect(overviewLevel({ width: 300, height: 200 })).toBe(0)
    expect(overviewLevel({ width: 6000, height: 4000 })).toBe(4)
  })
})
