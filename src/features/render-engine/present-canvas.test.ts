import { describe, expect, it } from 'vitest'

import {
  PRESENT_ROOM_SIDE,
  presentLayout,
  presentRoom,
} from '@/features/render-engine/present-canvas'
import { TextureSizeError } from '@/features/render-engine/render-engine-errors'

const TILE = { width: 512, height: 512 }
const OVERVIEW = { width: 300, height: 200 }

function indexes(batches: ReturnType<typeof presentLayout>): number[][] {
  return batches.map((batch) => batch.places.map((place) => place.index))
}

describe('the room on the canvas the pictures of a render are read back from', () => {
  it('is a fixed room, whatever the pictures, so one render with many pictures does not grow the canvas for every read after it', () => {
    const room = { width: PRESENT_ROOM_SIDE, height: PRESENT_ROOM_SIDE }
    expect(presentRoom([TILE], { width: 1, height: 1 }, 4096)).toEqual(room)
    expect(
      presentRoom(
        Array.from({ length: 12 }, () => TILE),
        room,
        4096,
      ),
    ).toEqual(room)
  })

  it('grows to hold a picture bigger than it, and to the canvas when that has grown already', () => {
    expect(
      presentRoom(
        [{ width: 2000, height: 300 }],
        { width: 1, height: 1 },
        4096,
      ),
    ).toEqual({ width: 2000, height: PRESENT_ROOM_SIDE })
    expect(presentRoom([TILE], { width: 2000, height: 1500 }, 4096)).toEqual({
      width: 2000,
      height: 1500,
    })
  })

  it('is no bigger than the GPU holds', () => {
    expect(
      presentRoom([{ width: 4, height: 4 }], { width: 1, height: 1 }, 8),
    ).toEqual({
      width: 8,
      height: 8,
    })
  })

  it('refuses a picture bigger than the GPU holds', () => {
    expect(() =>
      presentRoom([{ width: 9, height: 1 }], { width: 1, height: 1 }, 8),
    ).toThrow(TextureSizeError)
  })
})

describe('where the pictures of a render go in the room, to be read back together', () => {
  it('puts pictures side by side from the top left corner', () => {
    expect(
      presentLayout(
        [
          { width: 4, height: 5 },
          { width: 2, height: 3 },
        ],
        { width: 8, height: 8 },
      ),
    ).toEqual([
      {
        width: 6,
        height: 5,
        places: [
          { index: 0, left: 0, top: 0 },
          { index: 1, left: 4, top: 0 },
        ],
      },
    ])
  })

  it('places the tallest pictures first, so a row wastes no room under a short one', () => {
    const [batch] = presentLayout([OVERVIEW, TILE, TILE], {
      width: PRESENT_ROOM_SIDE,
      height: PRESENT_ROOM_SIDE,
    })
    expect(batch).toEqual({
      width: 1024,
      height: 712,
      places: [
        { index: 1, left: 0, top: 0 },
        { index: 2, left: 512, top: 0 },
        { index: 0, left: 0, top: 512 },
      ],
    })
  })

  it('reads in another batch the pictures the room has no place for', () => {
    const batches = presentLayout([TILE, TILE, TILE, TILE, TILE, OVERVIEW], {
      width: PRESENT_ROOM_SIDE,
      height: PRESENT_ROOM_SIDE,
    })
    expect(indexes(batches)).toEqual([
      [0, 1, 2, 3],
      [4, 5],
    ])
    expect(batches[1]).toMatchObject({ width: 812, height: 512 })
  })

  it('lays out nothing for no pictures', () => {
    expect(presentLayout([], { width: 8, height: 8 })).toEqual([])
  })
})
