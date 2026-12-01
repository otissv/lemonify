import { describe, expect, it } from 'vitest'

import {
  PICTURE_HEIGHT_HEADER,
  PICTURE_WIDTH_HEADER,
  pictureSizeFromHeaders,
} from '@/features/documents/picture-size-headers'

describe('the size of the picture an image is a copy of, as a response says it', () => {
  it('is read from the two headers', () => {
    const headers = new Headers({
      [PICTURE_WIDTH_HEADER]: '4000',
      [PICTURE_HEIGHT_HEADER]: '3000',
    })

    expect(pictureSizeFromHeaders(headers)).toEqual({
      width: 4000,
      height: 3000,
    })
  })

  it('is not known when a header is missing or not a whole number of pixels', () => {
    for (const [width, height] of [
      ['4000', undefined],
      ['0', '10'],
      ['-1', '10'],
      ['1.5', '10'],
      ['wide', '10'],
    ]) {
      const headers = new Headers()
      if (width !== undefined) headers.set(PICTURE_WIDTH_HEADER, width)
      if (height !== undefined) headers.set(PICTURE_HEIGHT_HEADER, height)
      expect(pictureSizeFromHeaders(headers)).toBeUndefined()
    }
  })
})
