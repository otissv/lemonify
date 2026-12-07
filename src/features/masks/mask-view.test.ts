import { describe, expect, it } from 'vitest'

import {
  MASK_TINT,
  maskAlonePixels,
  maskTintPixels,
  maskViewPicture,
  maskViewSelection,
} from '@/features/masks/mask-view'
import type { Mask } from '@/features/masks/mask'
import type { Selection } from '@/features/painting/selection'

const CANVAS = { width: 40, height: 20 }
const CLIP: ReadonlyArray<[number, number]> = [
  [0, 0],
  [40, 0],
  [40, 20],
  [0, 20],
]
const LEFT_HALF: Mask = {
  density: 100,
  steps: [
    {
      op: 'shape',
      mode: 'add',
      strength: 100,
      shape: { kind: 'rectangle', from: [0, 0], to: [20, 20] },
    },
  ],
}

function greyAt(
  picture: { width: number; greys: Uint8Array },
  x: number,
  y: number,
): number {
  return picture.greys[y * picture.width + x] ?? -1
}

describe('seeing a mask while it is edited (masks section 6)', () => {
  it("works out a mask's greys over the space it lies in, as the picture is masked with", () => {
    const picture = maskViewPicture(
      maskViewSelection(LEFT_HALF, CANVAS),
      CLIP,
      40,
    )

    expect(picture.box).toEqual({ left: 0, top: 0, right: 40, bottom: 20 })
    expect(greyAt(picture, 5, 10)).toBe(255)
    expect(greyAt(picture, 35, 10)).toBe(0)
  })

  it('shows all of it hidden for a Quick Mask with nothing selected', () => {
    const picture = maskViewPicture(undefined, CLIP, 40)

    expect(picture.greys.every((grey) => grey === 0)).toBe(true)
  })

  it('works out a selection in Quick Mask as the selection it is', () => {
    const selection: Selection = {
      steps: [
        {
          op: 'shape',
          mode: 'add',
          strength: 100,
          shape: { kind: 'rectangle', from: [0, 0], to: [20, 20] },
        },
        { op: 'invert' },
      ],
    }

    const picture = maskViewPicture(selection, CLIP, 40)

    expect(greyAt(picture, 5, 10)).toBe(0)
    expect(greyAt(picture, 35, 10)).toBe(255)
  })

  it('is worked out at no more than the size asked, for a large canvas', () => {
    const picture = maskViewPicture(
      maskViewSelection(LEFT_HALF, CANVAS),
      CLIP,
      10,
    )

    expect(picture.width).toBe(10)
    expect(picture.height).toBe(5)
    expect(picture.greys).toHaveLength(50)
  })

  it('tints what is hidden, partly where grey, and leaves what shows clear', () => {
    const tinted = maskTintPixels(Uint8Array.from([0, 128, 255]))

    expect([...tinted.slice(0, 4)]).toEqual([
      MASK_TINT.red,
      MASK_TINT.green,
      MASK_TINT.blue,
      MASK_TINT.alpha,
    ])
    expect(tinted[7]).toBe(Math.round((MASK_TINT.alpha * 127) / 255))
    expect(tinted[11]).toBe(0)
  })

  it('shows the mask alone as its greys, opaque', () => {
    const alone = maskAlonePixels(Uint8Array.from([0, 128, 255]))

    expect([...alone]).toEqual([
      0, 0, 0, 255, 128, 128, 128, 255, 255, 255, 255, 255,
    ])
  })
})
