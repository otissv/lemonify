// @vitest-environment node
import { describe, expect, it } from 'vitest'

import { ImageOptionsError } from '../../../src/lib/images/errors.ts'
import {
  documentStepRemoveObjectCommand,
  rectanglesFromFlags,
} from './document-step-remove-object.ts'

describe('document step remove-object (AI tools decision 18)', () => {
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

  it('takes --rect more than once, and an area image', () => {
    const parsed = documentStepRemoveObjectCommand.parse([
      'doc-1',
      'layer-1',
      '--rect',
      '1,2,3,4',
      '--rect',
      '5,6,7,8',
      '--area',
      'area.png',
    ])
    if (parsed.kind !== 'run') throw new Error('Expected a command to run.')
    expect(parsed.options).toMatchObject({
      documentId: 'doc-1',
      layerId: 'layer-1',
      rect: ['1,2,3,4', '5,6,7,8'],
      area: 'area.png',
    })
  })
})
