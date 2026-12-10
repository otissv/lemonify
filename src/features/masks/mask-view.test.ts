import { describe, expect, it } from 'vitest'

import {
  maskAlonePixels,
  maskTintPixels,
  maskViewPicture,
  maskViewSelection,
  plannedMaskViewPicture,
  viewPartsSince,
  viewPixelsInto,
} from '@/features/masks/mask-view'
import { DEFAULT_MASK_TINT } from '@/features/masks/mask-tint'
import type { PlannedMaskView } from '@/features/masks/mask-view'
import type { MaskPixels } from '@/features/masks/mask-image'
import { canvasFrame } from '@/features/painting/layer-space'
import { StrokeDraft, strokePoint } from '@/features/painting/stroke-builder'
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
    const tinted = maskTintPixels(
      Uint8Array.from([0, 128, 255]),
      DEFAULT_MASK_TINT,
    )

    expect([...tinted.slice(0, 4)]).toEqual([255, 0, 0, 128])
    expect(tinted[7]).toBe(64)
    expect(tinted[11]).toBe(0)
  })

  it('tints in the colour and opacity chosen (decision 25)', () => {
    const greys = Uint8Array.from([0, 255])
    const tint = { colour: '#0080ff', opacity: 100 }

    expect([...maskTintPixels(greys, tint)]).toEqual([
      0, 128, 255, 255, 0, 128, 255, 0,
    ])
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
    expect(planned).toMatchObject(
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

describe('seeing a mask while a stroke is painted on it (masks decision 23)', () => {
  const SPACE = { width: 400, height: 300 }
  const WHOLE: ReadonlyArray<[number, number]> = [
    [0, 0],
    [400, 0],
    [400, 300],
    [0, 300],
  ]
  const BLURRED: Mask = {
    density: 90,
    painting: { head: '2b0c1d64-6f5e-4c0f-9a51-6d1b3c9e7a63', count: 1 },
    steps: [
      {
        op: 'shape',
        mode: 'add',
        strength: 100,
        shape: { kind: 'rectangle', from: [0, 0], to: [200, 300] },
      },
      { op: 'painting' },
      { op: 'blur', radius: 3 },
    ],
  }

  it('works out again only what each move changed, and gives what working it out whole gives', () => {
    const frame = canvasFrame(SPACE)
    const draft = new StrokeDraft('2b0c1d64-6f5e-4c0f-9a51-6d1b3c9e7a63', {
      tool: 'paint',
      colour: '#000000',
      size: 16,
      hardness: 70,
      opacity: 100,
      flow: 100,
      spacing: 10,
      pressure: false,
    })
    let before: PlannedMaskView | undefined
    for (let move = 0; move < 60; move += 1) {
      draft.add(
        strokePoint(
          { x: 20 + move * 6, y: 150 + Math.sin(move / 6) * 90 },
          1,
          frame,
        ),
      )
      const planned = {
        mask: BLURRED,
        images: {},
        painting: [
          { stroke: draft.saved(SPACE, frame), digest: `view-move-${move}` },
        ],
      }
      const read = (): never => {
        throw new Error('This mask reads no image.')
      }
      const drawn = plannedMaskViewPicture(
        planned,
        SPACE,
        WHOLE,
        300,
        read,
        before,
      )
      if (move % 9 === 0 || move === 59)
        expect(drawn.greys).toEqual(
          plannedMaskViewPicture(planned, SPACE, WHOLE, 300, read).greys,
        )
      before = drawn
    }
  })

  it('redraws only the parts it says changed, and they make the whole picture again', () => {
    const frame = canvasFrame(SPACE)
    const draft = new StrokeDraft('2b0c1d64-6f5e-4c0f-9a51-6d1b3c9e7a63', {
      tool: 'paint',
      colour: '#000000',
      size: 16,
      hardness: 70,
      opacity: 100,
      flow: 100,
      spacing: 10,
      pressure: false,
    })
    const read = (): never => {
      throw new Error('This mask reads no image.')
    }
    let before: PlannedMaskView | undefined
    let tint: Uint8ClampedArray | undefined
    let alone: Uint8ClampedArray | undefined
    for (let move = 0; move < 30; move += 1) {
      draft.add(strokePoint({ x: 30 + move * 10, y: 120 }, 1, frame))
      const drawn = plannedMaskViewPicture(
        {
          mask: BLURRED,
          images: {},
          painting: [
            { stroke: draft.saved(SPACE, frame), digest: `parts-move-${move}` },
          ],
        },
        SPACE,
        WHOLE,
        300,
        read,
        before,
      )
      if (tint === undefined || alone === undefined) {
        expect(before).toBeUndefined()
        tint = maskTintPixels(drawn.greys, DEFAULT_MASK_TINT)
        alone = maskAlonePixels(drawn.greys)
      } else {
        const parts = before && viewPartsSince(drawn, before.serial)
        if (parts === undefined) throw new Error('The view forgot its parts.')
        for (const part of parts) {
          const inPicture = {
            left: part.left - drawn.box.left,
            top: part.top - drawn.box.top,
            right: part.right - drawn.box.left,
            bottom: part.bottom - drawn.box.top,
          }
          viewPixelsInto(
            tint,
            drawn.greys,
            drawn.width,
            inPicture,
            DEFAULT_MASK_TINT,
          )
          viewPixelsInto(alone, drawn.greys, drawn.width, inPicture, undefined)
        }
      }
      before = drawn
    }
    if (before === undefined) throw new Error('No move was drawn.')
    expect(viewPartsSince(before, -1)).toBeUndefined()
    expect(tint).toEqual(maskTintPixels(before.greys, DEFAULT_MASK_TINT))
    expect(alone).toEqual(maskAlonePixels(before.greys))
  })
})
