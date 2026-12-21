import { describe, expect, it } from 'vitest'

import {
  canvasPicture,
  clearRegion,
} from '@/features/render-engine/pictures/fill-picture'
import { RenderProgram } from '@/features/render-engine/programs'
import { RenderPlanError } from '@/features/render-engine/render-engine-errors'

const CANVAS = { width: 1000, height: 600, background: '#ff0000' }

describe('a blank canvas at a level', () => {
  it('is the canvas halved at each level, rounding up', () => {
    const picture = canvasPicture(CANVAS).at(3)
    expect(picture.size).toEqual({ width: 1000, height: 600 })
    expect(picture.drawn).toEqual({ width: 125, height: 75 })
  })

  it('fills a region with its background, named by its size and colour alone, so a region the same size anywhere is the same picture', () => {
    const picture = canvasPicture(CANVAS).at(0)
    const first = picture.region({ left: 0, top: 0, width: 512, height: 88 })
    const moved = picture.region({
      left: 488,
      top: 512,
      width: 512,
      height: 88,
    })

    expect(first.nodes).toEqual([
      {
        kind: 'pass',
        key: first.drawn.key,
        program: RenderProgram.Fill,
        inputs: [],
        uniforms: [1, 0, 0, 1],
        width: 512,
        height: 88,
      },
    ])
    expect(moved.drawn.key).toBe(first.drawn.key)
    expect(first.drawn).toMatchObject({ width: 512, height: 88 })
  })

  it('refuses a region that is not inside it', () => {
    expect(() =>
      canvasPicture(CANVAS)
        .at(1)
        .region({ left: 0, top: 0, width: 501, height: 1 }),
    ).toThrow(RenderPlanError)
  })

  it('has a see-through region for what lies past a picture’s edges', () => {
    const clear = clearRegion({ width: 4, height: 2 })
    expect(clear.nodes).toMatchObject([
      {
        program: RenderProgram.Fill,
        uniforms: [0, 0, 0, 0],
        width: 4,
        height: 2,
      },
    ])
  })
})
