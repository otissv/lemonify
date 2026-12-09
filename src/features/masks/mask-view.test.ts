import { describe, expect, it } from 'vitest'

import {
  MASK_TINT,
  maskAlonePixels,
  maskTintPixels,
  maskViewPicture,
  maskViewSelection,
  plannedMaskViewPicture,
} from '@/features/masks/mask-view'
import type { MaskPixels } from '@/features/masks/mask-image'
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

const IMAGE_ID = '2b0c1d64-6f5e-4c0f-9a51-6d1b3c9e7a61'

/** 40 × 20, opaque on its right half only. */
function rightHalfImage(): MaskPixels {
  const data = new Uint8Array(40 * 20 * 4)
  for (let y = 0; y < 20; y += 1)
    for (let x = 20; x < 40; x += 1) data[(y * 40 + x) * 4 + 3] = 255
  return { width: 40, height: 20, data }
}

describe('seeing a mask the browser draws, its library images and painting included (masks decision 23)', () => {
  it('gives the same greys as the mask loaded whole, for a mask that reads only itself', () => {
    const planned = plannedMaskViewPicture(
      { mask: LEFT_HALF, images: {} },
      CANVAS,
      CLIP,
      40,
      () => {
        throw new Error('This mask reads no image.')
      },
    )
    expect(planned).toEqual(
      maskViewPicture(maskViewSelection(LEFT_HALF, CANVAS), CLIP, 40),
    )
  })

  it('reads a library image through the read it is given', () => {
    const asked: string[] = []
    const picture = plannedMaskViewPicture(
      {
        mask: {
          density: 100,
          steps: [
            {
              op: 'image',
              mode: 'add',
              strength: 100,
              image: {
                sourceId: IMAGE_ID,
                channel: 'alpha',
                fit: 'inside',
                anchor: 'centre',
                x: 0,
                y: 0,
                scale: 100,
                rotation: 0,
              },
            },
          ],
        },
        images: { [IMAGE_ID]: '/library/right-half' },
      },
      CANVAS,
      CLIP,
      40,
      (path) => {
        asked.push(path)
        return rightHalfImage()
      },
    )
    expect(asked).toEqual(['/library/right-half'])
    expect(greyAt(picture, 5, 10)).toBe(0)
    expect(greyAt(picture, 35, 10)).toBe(255)
  })

  it('draws its painting, a stroke being painted included', () => {
    const picture = plannedMaskViewPicture(
      {
        mask: {
          density: 100,
          painting: { head: '2b0c1d64-6f5e-4c0f-9a51-6d1b3c9e7a62', count: 1 },
          steps: [{ op: 'painting' }],
        },
        images: {},
        painting: [
          {
            digest: 'live',
            stroke: {
              tool: 'paint',
              id: '2b0c1d64-6f5e-4c0f-9a51-6d1b3c9e7a62',
              colour: '#ffffff',
              brush: {
                size: 6,
                hardness: 100,
                opacity: 100,
                flow: 100,
                spacing: 10,
              },
              points: [
                [2, 10, 1],
                [12, 10, 1],
              ],
              clip: [
                [0, 0],
                [40, 0],
                [40, 20],
                [0, 20],
              ],
            },
          },
        ],
      },
      CANVAS,
      CLIP,
      40,
      () => {
        throw new Error('This mask reads no image.')
      },
    )
    expect(greyAt(picture, 7, 10)).toBe(255)
    expect(greyAt(picture, 30, 10)).toBe(0)
  })
})
