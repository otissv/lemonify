import { describe, expect, it } from 'vitest'

import { engineViews } from '@/features/documents/screen-tiles'
import type { ViewFrame } from '@/features/viewport/viewport'

const LARGE = { width: 8000, height: 6000 }

function frame(pixelRatio = 1): ViewFrame {
  return {
    viewWidth: 1000,
    viewHeight: 750,
    pictureWidth: LARGE.width,
    pictureHeight: LARGE.height,
    pixelRatio,
  }
}

function names(
  tiles: ReadonlyArray<{ level: number; column: number; row: number }>,
) {
  return tiles.map(({ level, column, row }) => `${level}_${column}_${row}`)
}

describe('the tiles the canvas draws for the screen (decisions 27 and 28 of the browser preview to-do)', () => {
  it('always draws the whole picture in one tile, under the rest', () => {
    const views = engineViews(LARGE, undefined)
    expect(views.overview).toEqual({
      level: 4,
      tiles: [{ level: 4, column: 0, row: 0 }],
    })
    expect(views.detail).toBeUndefined()
  })

  it('draws nothing more for a picture one tile holds, however far in it is zoomed', () => {
    const small = { width: 300, height: 200 }
    const views = engineViews(small, {
      viewport: { zoom: 8, x: 0.5, y: 0.5 },
      frame: { ...frame(), pictureWidth: 300, pictureHeight: 200 },
    })
    expect(views.overview.level).toBe(0)
    expect(views.detail).toBeUndefined()
  })

  it('draws the tiles on screen from the smallest level with a pixel for each device pixel', () => {
    const views = engineViews(LARGE, {
      viewport: { zoom: 0.125, x: 0.5, y: 0.5 },
      frame: frame(),
    })
    expect(views.detail?.level).toBe(3)
    expect(names(views.detail?.tiles ?? [])).toEqual([
      '3_0_0',
      '3_1_0',
      '3_0_1',
      '3_1_1',
    ])
  })

  it('draws only the tiles on screen at full size at 100%', () => {
    const views = engineViews(LARGE, {
      viewport: { zoom: 1, x: 0.5, y: 0.5 },
      frame: frame(),
    })
    expect(names(views.detail?.tiles ?? [])).toEqual([
      '0_6_5',
      '0_7_5',
      '0_8_5',
      '0_6_6',
      '0_7_6',
      '0_8_6',
    ])
  })

  it('counts device pixels, so a sharper screen draws from a bigger level', () => {
    const views = engineViews(LARGE, {
      viewport: { zoom: 0.25, x: 0.5, y: 0.5 },
      frame: frame(2),
    })
    expect(views.detail?.level).toBe(2)
  })
})
