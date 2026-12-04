import { describe, expect, it } from 'vitest'

import {
  surfaceOf,
  tilesLayout,
  topTiles,
  viewLayout,
} from '@/features/documents/surface-layout'
import { RenderPlanError } from '@/features/render-engine/render-engine-errors'

const DRAWN = { width: 1200, height: 900 }
const TILES = {
  level: 1,
  drawn: DRAWN,
  tiles: [
    { area: { left: 512, top: 0, width: 512, height: 512 } },
    { area: { left: 1024, top: 0, width: 176, height: 512 } },
    { area: { left: 512, top: 512, width: 512, height: 388 } },
    { area: { left: 1024, top: 512, width: 176, height: 388 } },
  ],
}

describe('where the engine’s canvas lies over a picture (decision 41 of the browser preview to-do)', () => {
  it('lies over the tiles together, as one rectangle of their level', () => {
    expect(tilesLayout(TILES)).toMatchObject({
      level: 1,
      drawn: DRAWN,
      area: { left: 512, top: 0, width: 688, height: 900 },
    })
  })

  it('is named by its level, the level’s size and the part it covers, and by nothing else', () => {
    const same = tilesLayout({ ...TILES, tiles: [...TILES.tiles].reverse() })
    expect(same.key).toBe(tilesLayout(TILES).key)
    expect(tilesLayout({ ...TILES, level: 2 }).key).not.toBe(same.key)
    expect(
      tilesLayout({ ...TILES, drawn: { width: 1201, height: 900 } }).key,
    ).not.toBe(same.key)
    expect(
      tilesLayout({ ...TILES, tiles: TILES.tiles.slice(0, 2) }).key,
    ).not.toBe(same.key)
  })

  it('is the same for a view before it is drawn as for its tiles once drawn', () => {
    const layout = viewLayout(
      { width: 2400, height: 1800 },
      {
        level: 1,
        tiles: [
          { level: 1, column: 1, row: 0 },
          { level: 1, column: 2, row: 0 },
          { level: 1, column: 1, row: 1 },
          { level: 1, column: 2, row: 1 },
        ],
      },
    )
    expect(layout).toEqual(tilesLayout(TILES))
  })

  it('has no layout for no tiles', () => {
    expect(() => tilesLayout({ ...TILES, tiles: [] })).toThrow(RenderPlanError)
  })

  it('shows each tile by its key, placed from the layout’s top left corner', () => {
    const layout = tilesLayout(TILES)
    const tiles = TILES.tiles.map((tile, index) => ({
      ...tile,
      key: `tile-${index}`,
    }))
    expect(surfaceOf(layout, tiles)).toEqual({
      width: 688,
      height: 900,
      places: [
        { key: 'tile-0', left: 0, top: 0 },
        { key: 'tile-1', left: 512, top: 0 },
        { key: 'tile-2', left: 0, top: 512 },
        { key: 'tile-3', left: 512, top: 512 },
      ],
    })
  })

  it('takes the sharp tiles as the ones on top, or else the whole picture small', () => {
    expect(topTiles({ overview: 'small', detail: 'sharp' })).toBe('sharp')
    expect(topTiles({ overview: 'small' })).toBe('small')
  })
})
