import { describe, expect, it } from 'vitest'

import {
  sameShown,
  shownFrameOf,
  tileBitmap,
} from '@/features/documents/engine-frame'
import type { EngineFrame } from '@/features/documents/document-render'
import { StepViewPart } from '@/features/overlay/step-view'
import { FakeFrame } from '@/features/render-engine/testing/fake-renderer'

const OVERVIEW = new FakeFrame(250, 125)
const LEFT = new FakeFrame(512, 500)

/** A 2000 by 1000 picture: whole at level 3, and one tile of level 1 on screen. */
function frame(names: { overview: string; left: string }): EngineFrame {
  return {
    key: names.overview,
    size: { width: 2000, height: 1000 },
    overview: {
      level: 3,
      drawn: { width: 250, height: 125 },
      tiles: [
        {
          tile: { level: 3, column: 0, row: 0 },
          area: { left: 0, top: 0, width: 250, height: 125 },
          key: names.overview,
        },
      ],
    },
    detail: {
      level: 1,
      drawn: { width: 1000, height: 500 },
      tiles: [
        {
          tile: { level: 1, column: 0, row: 0 },
          area: { left: 0, top: 0, width: 512, height: 500 },
          key: names.left,
        },
      ],
    },
    bitmaps: new Map<string, ImageBitmap>([
      [names.overview, OVERVIEW],
      [names.left, LEFT],
    ]),
  }
}

const FIRST = frame({ overview: 'overview-1', left: 'left-1' })
const NEXT = frame({ overview: 'overview-2', left: 'left-2' })

describe('what the page lays out of a frame the engine drew (decision 41 of the browser preview to-do)', () => {
  it('is its size and where its tiles are, named as it is told, without what the tiles show', () => {
    expect(shownFrameOf(FIRST, 'saved')).toEqual({
      picture: 'saved',
      size: { width: 2000, height: 1000 },
      overview: {
        level: 3,
        drawn: { width: 250, height: 125 },
        tiles: [
          {
            tile: { level: 3, column: 0, row: 0 },
            area: { left: 0, top: 0, width: 250, height: 125 },
          },
        ],
      },
      detail: {
        level: 1,
        drawn: { width: 1000, height: 500 },
        tiles: [
          {
            tile: { level: 1, column: 0, row: 0 },
            area: { left: 0, top: 0, width: 512, height: 500 },
          },
        ],
      },
    })
  })

  it('is the same for the next drawing of the same tiles, whatever they show', () => {
    expect(
      sameShown(shownFrameOf(FIRST, 'saved'), shownFrameOf(NEXT, 'saved')),
    ).toBe(true)
  })

  it('differs once the picture is another, or its size, its tiles or the step picture it is', () => {
    const shown = shownFrameOf(FIRST, 'saved')
    const { detail: _detail, ...whole } = FIRST
    const moved: EngineFrame = {
      ...FIRST,
      detail: FIRST.detail && {
        ...FIRST.detail,
        tiles: FIRST.detail.tiles.map((tile) => ({
          ...tile,
          tile: { ...tile.tile, column: 1 },
        })),
      },
    }
    const view = { stepId: 'step', part: StepViewPart.Tool }

    expect(sameShown(shown, shownFrameOf(FIRST, 'other'))).toBe(false)
    expect(sameShown(shown, shownFrameOf(whole, 'saved'))).toBe(false)
    expect(sameShown(shown, shownFrameOf(moved, 'saved'))).toBe(false)
    expect(
      sameShown(
        shown,
        shownFrameOf({ ...FIRST, size: { width: 1, height: 1 } }, 'saved'),
      ),
    ).toBe(false)
    expect(sameShown(shown, shownFrameOf({ ...FIRST, view }, 'saved'))).toBe(
      false,
    )
    expect(
      sameShown(
        shownFrameOf({ ...FIRST, view }, 'saved'),
        shownFrameOf({ ...NEXT, view: { ...view } }, 'saved'),
      ),
    ).toBe(true)
  })
})

describe('the frame of a tile', () => {
  it('is found by where the tile is, at either level', () => {
    expect(tileBitmap(NEXT, { level: 3, column: 0, row: 0 })).toBe(OVERVIEW)
    expect(tileBitmap(NEXT, { level: 1, column: 0, row: 0 })).toBe(LEFT)
  })

  it('is none for a tile the frame does not have', () => {
    expect(tileBitmap(NEXT, { level: 1, column: 1, row: 0 })).toBeUndefined()
    expect(tileBitmap(NEXT, { level: 2, column: 0, row: 0 })).toBeUndefined()
  })
})
