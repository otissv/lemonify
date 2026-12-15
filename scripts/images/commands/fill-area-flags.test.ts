// @vitest-environment node
import { describe, expect, it } from 'vitest'

import { ImageOptionsError } from '../../../src/lib/images/errors.ts'
import { ValidationError } from '../../../src/server/errors.ts'
import { areaImage, rectanglesFromFlags } from './fill-area-flags.ts'

describe('the area flags of remove-object and generative-fill (AI tools decisions 18 and 104)', () => {
  it("reads rectangles in the layer's own pixels, which may start off its top left", () => {
    expect(rectanglesFromFlags(['10,20,30,40', '-3.5,-2,4,5'])).toEqual([
      { left: 10, top: 20, width: 30, height: 40 },
      { left: -3.5, top: -2, width: 4, height: 5 },
    ])
    expect(rectanglesFromFlags([])).toEqual([])
  })

  it('refuses a rectangle that is not four numbers or has no size, in plain words', () => {
    for (const text of ['10', 'a,b,c,d', '1,2,3', '1,2,0,4'])
      expect(() => rectanglesFromFlags([text])).toThrow()
    expect(() => rectanglesFromFlags(['1,2,3'])).toThrow(ImageOptionsError)
    expect(() => rectanglesFromFlags(['1,2,3'])).toThrow(
      /left,top,width,height/,
    )
  })

  it('reads no area image when none is given, and refuses one that does not exist', async () => {
    expect(await areaImage(undefined)).toBeUndefined()
    await expect(areaImage('/nowhere/area.png')).rejects.toThrow(
      ValidationError,
    )
  })
})
