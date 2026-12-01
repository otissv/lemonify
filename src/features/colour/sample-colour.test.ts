import { afterEach, describe, expect, it, vi } from 'vitest'

import { PictureSourceKind } from '@/features/documents/picture-source'

import { pixelAt, samplePicture } from './sample-colour'

describe('sampling the picture', () => {
  it('finds the pixel under a point given as a share of the picture, kept inside it', () => {
    expect(pixelAt({ x: 0.5, y: 0.25 }, { width: 10, height: 8 })).toEqual({
      x: 5,
      y: 2,
    })
    expect(pixelAt({ x: 1, y: 1 }, { width: 10, height: 8 })).toEqual({
      x: 9,
      y: 7,
    })
    expect(pixelAt({ x: -0.2, y: 0 }, { width: 10, height: 8 })).toEqual({
      x: 0,
      y: 0,
    })
  })
})

describe('sampling a frame the browser engine drew (section 4 of the browser preview to-do)', () => {
  const bitmap = {
    width: 4,
    height: 2,
    close: () => undefined,
  } as unknown as ImageBitmap
  const frame = {
    kind: PictureSourceKind.Frame,
    frame: { key: 'k', bitmap, size: { width: 40, height: 20 } },
  } as const

  function context(rgba: [number, number, number, number]) {
    return {
      drawImage: vi.fn(),
      getImageData: vi
        .fn()
        .mockReturnValue({ data: new Uint8ClampedArray(rgba) }),
    }
  }

  const realGetContext = Object.getOwnPropertyDescriptor(
    HTMLCanvasElement.prototype,
    'getContext',
  )

  /** Every canvas made from now on draws into this context. */
  function drawInto(drawn: ReturnType<typeof context>): void {
    Object.defineProperty(HTMLCanvasElement.prototype, 'getContext', {
      configurable: true,
      value: () => drawn,
    })
  }

  afterEach(() => {
    if (realGetContext !== undefined) {
      Object.defineProperty(
        HTMLCanvasElement.prototype,
        'getContext',
        realGetContext,
      )
    }
  })

  it('reads the engine’s pixel under the point, opaque', async () => {
    const drawn = context([10, 20, 30, 128])
    drawInto(drawn)

    const colour = await samplePicture(frame, { x: 0.6, y: 0.9 })

    expect(drawn.drawImage).toHaveBeenCalledWith(bitmap, 2, 1, 1, 1, 0, 0, 1, 1)
    expect(colour).toEqual({ r: 10, g: 20, b: 30, alpha: 1 })
  })

  it('gives nothing where the frame is see-through', async () => {
    drawInto(context([10, 20, 30, 0]))

    expect(await samplePicture(frame, { x: 0.5, y: 0.5 })).toBeUndefined()
  })
})
