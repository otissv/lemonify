import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import {
  showFrame,
  testFrame,
} from '@/features/documents/testing/engine-frames'
import type { FramePicture } from '@/features/documents/testing/engine-frames'
import { FakeFrame } from '@/features/render-engine/testing/fake-renderer'
import {
  INITIAL_BROWSER_PICTURE_STATE,
  useBrowserPictureStore,
} from '@/store/browser-picture-store'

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

describe('sampling a frame the browser engine drew (sections 4 and 5.1 of the browser preview to-do)', () => {
  const overview = testFrame('k', { width: 4, height: 2 })
  const bitmap = overview.bitmap
  const whole = { ...overview, size: { width: 40, height: 20 } }
  /** The right half of the picture drawn at full size, in one tile of 20 by 20. */
  const sharp = new FakeFrame(20, 20)
  /** The picture on screen with only the whole picture small drawn. */
  const frame = (): FramePicture => showFrame('doc', whole)
  /** The picture on screen with its right half drawn sharp too. */
  const detailed = (): FramePicture =>
    showFrame('doc', {
      ...whole,
      detail: {
        level: 0,
        drawn: { width: 40, height: 20 },
        tiles: [
          {
            tile: { level: 0, column: 1, row: 0 },
            area: { left: 20, top: 0, width: 20, height: 20 },
            key: 'sharp',
          },
        ],
      },
      bitmaps: new Map([...overview.bitmaps, ['sharp', sharp]]),
    })

  beforeEach(() => {
    useBrowserPictureStore.setState(INITIAL_BROWSER_PICTURE_STATE)
  })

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

    const colour = await samplePicture(frame(), { x: 0.6, y: 0.9 })

    expect(drawn.drawImage).toHaveBeenCalledWith(bitmap, 2, 1, 1, 1, 0, 0, 1, 1)
    expect(colour).toEqual({ r: 10, g: 20, b: 30, alpha: 1 })
  })

  it('reads the sharpest tile under the point (decision 27)', async () => {
    const drawn = context([10, 20, 30, 255])
    drawInto(drawn)

    await samplePicture(detailed(), { x: 0.6, y: 0.9 })

    expect(drawn.drawImage).toHaveBeenCalledWith(sharp, 4, 18, 1, 1, 0, 0, 1, 1)
  })

  it('reads the whole picture small where no sharper tile is on screen', async () => {
    const drawn = context([10, 20, 30, 255])
    drawInto(drawn)

    await samplePicture(detailed(), { x: 0.2, y: 0.9 })

    expect(drawn.drawImage).toHaveBeenCalledWith(bitmap, 0, 1, 1, 1, 0, 0, 1, 1)
  })

  it('gives nothing where the frame is see-through', async () => {
    drawInto(context([10, 20, 30, 0]))

    expect(await samplePicture(frame(), { x: 0.5, y: 0.5 })).toBeUndefined()
  })

  it('reads the frame on screen now, not the one the picture was laid out for (decision 41)', async () => {
    const drawn = context([10, 20, 30, 255])
    drawInto(drawn)
    const picture = frame()
    const next = testFrame('k/live/1', { width: 4, height: 2 })
    showFrame('doc', { ...next, size: whole.size }, true)

    await samplePicture(picture, { x: 0.6, y: 0.9 })

    expect(drawn.drawImage).toHaveBeenCalledWith(
      next.bitmap,
      2,
      1,
      1,
      1,
      0,
      0,
      1,
      1,
    )
  })

  it('gives nothing once the document has no frame', async () => {
    drawInto(context([10, 20, 30, 255]))
    const picture = frame()
    useBrowserPictureStore.getState().forgetPictures('doc')

    expect(await samplePicture(picture, { x: 0.5, y: 0.5 })).toBeUndefined()
  })
})
