import { describe, expect, it } from 'vitest'

import { resizedPicture } from '@/features/render-engine/pictures/resized-picture'
import {
  Axis,
  ColourEncoding,
  RenderProgram,
} from '@/features/render-engine/programs'
import type { RenderNode } from '@/features/render-engine/render-graph'
import {
  recordedKey,
  recordingPicture,
} from '@/features/render-engine/testing/recording-picture'

const STRAIGHT = ColourEncoding.Straight
const PREMULTIPLIED = ColourEncoding.Premultiplied

function whole(width: number, height: number) {
  return { left: 0, top: 0, width, height }
}

/** Each pass by what it does and the size it makes; the window, the last three uniforms, apart. */
function summary(nodes: ReadonlyArray<RenderNode>) {
  return nodes.map((node) =>
    node.kind === 'pass'
      ? {
          program: node.program,
          uniforms: node.uniforms.slice(0, 4),
          size: [node.width, node.height],
        }
      : node.kind,
  )
}

function resize(
  from: [number, number],
  to: [number, number],
  output: ColourEncoding = STRAIGHT,
) {
  const input = recordingPicture('picture', { width: from[0], height: from[1] })
  return {
    input,
    picture: resizedPicture(input, { width: to[0], height: to[1] }, output),
  }
}

describe('a picture resized as libvips resizes with fit fill', () => {
  it('is the picture itself when it is already the size', () => {
    const { input, picture } = resize([30, 20], [30, 20])
    expect(picture).toBe(input)
  })

  it('shrinks down, then across, with lanczos3, premultiplied between passes', () => {
    const { picture } = resize([100, 80], [30, 40])
    const region = picture.region(whole(30, 40))
    expect(summary(region.nodes)).toEqual([
      {
        program: RenderProgram.Resample,
        uniforms: [Axis.Down, 2, STRAIGHT, PREMULTIPLIED],
        size: [100, 40],
      },
      {
        program: RenderProgram.Resample,
        uniforms: [Axis.Across, 100 / 30, PREMULTIPLIED, STRAIGHT],
        size: [30, 40],
      },
    ])
    expect(region.nodes[0]).toMatchObject({
      inputs: [recordedKey('picture', whole(100, 80))],
    })
    expect(region.nodes[1]).toMatchObject({ inputs: [region.nodes[0]?.key] })
    expect(picture.drawn).toEqual({ width: 30, height: 40 })
    expect(picture.size).toEqual({ width: 100, height: 80 })
  })

  it('box shrinks first by half the factor, whole, when that is more than one', () => {
    const { picture } = resize([50, 400], [50, 50])
    expect(summary(picture.region(whole(50, 50)).nodes)).toEqual([
      {
        program: RenderProgram.BoxShrink,
        uniforms: [Axis.Down, 4, STRAIGHT, PREMULTIPLIED],
        size: [50, 100],
      },
      {
        program: RenderProgram.Resample,
        uniforms: [Axis.Down, 2, PREMULTIPLIED, STRAIGHT],
        size: [50, 50],
      },
    ])
  })

  it('keeps the factor left after a box shrink as the whole factor over the box, not the sizes between', () => {
    const { picture } = resize([10, 333], [10, 50])
    expect(summary(picture.region(whole(10, 50)).nodes)).toEqual([
      {
        program: RenderProgram.BoxShrink,
        uniforms: [Axis.Down, 3, STRAIGHT, PREMULTIPLIED],
        size: [10, 111],
      },
      {
        program: RenderProgram.Resample,
        uniforms: [Axis.Down, 333 / 50 / 3, PREMULTIPLIED, STRAIGHT],
        size: [10, 50],
      },
    ])
  })

  it('grows both sides with Catmull-Rom once either grows, even a side that keeps its length', () => {
    const { picture } = resize([10, 10], [25, 10])
    expect(summary(picture.region(whole(25, 10)).nodes)).toEqual([
      {
        program: RenderProgram.Resample,
        uniforms: [Axis.Down, 1, STRAIGHT, PREMULTIPLIED],
        size: [10, 10],
      },
      {
        program: RenderProgram.Resample,
        uniforms: [Axis.Across, 10 / 25, PREMULTIPLIED, STRAIGHT],
        size: [25, 10],
      },
    ])
  })

  it('shrinks the side that shrinks before growing both', () => {
    const { picture } = resize([100, 10], [50, 20])
    expect(summary(picture.region(whole(50, 20)).nodes)).toEqual([
      {
        program: RenderProgram.Resample,
        uniforms: [Axis.Across, 2, STRAIGHT, PREMULTIPLIED],
        size: [50, 10],
      },
      {
        program: RenderProgram.Resample,
        uniforms: [Axis.Down, 0.5, PREMULTIPLIED, PREMULTIPLIED],
        size: [50, 20],
      },
      {
        program: RenderProgram.Resample,
        uniforms: [Axis.Across, 1, PREMULTIPLIED, STRAIGHT],
        size: [50, 20],
      },
    ])
  })

  it('can leave the last pass premultiplied for a pass after it in the same pipeline', () => {
    const kept = resize([100, 80], [30, 40], PREMULTIPLIED).picture.region(
      whole(30, 40),
    )
    const straight = resize([100, 80], [30, 40]).picture.region(whole(30, 40))
    expect(
      kept.nodes.map((node) =>
        node.kind === 'pass' ? node.uniforms.slice(2, 4) : [],
      ),
    ).toEqual([
      [STRAIGHT, PREMULTIPLIED],
      [PREMULTIPLIED, PREMULTIPLIED],
    ])
    expect(kept.drawn.key).not.toBe(straight.drawn.key)
  })

  it('reads only the part of the picture its filter reaches for a region, a pixel more each side, and says where each texture starts', () => {
    const { input, picture } = resize([1000, 10], [500, 10])
    const region = picture.region({ left: 100, top: 2, width: 50, height: 8 })

    expect(input.asked).toEqual([{ left: 194, top: 2, width: 112, height: 8 }])
    expect(region.nodes).toMatchObject([
      {
        program: RenderProgram.Resample,
        uniforms: [Axis.Across, 2, STRAIGHT, STRAIGHT, 100, 194, 1000],
        width: 50,
        height: 8,
      },
    ])
  })

  it('stops what it reads at the picture’s edge, whose pixels the shader repeats', () => {
    const { input, picture } = resize([1000, 10], [500, 10])
    picture.region({ left: 0, top: 0, width: 10, height: 10 })
    expect(input.asked).toEqual([{ left: 0, top: 0, width: 26, height: 10 }])
  })

  it('works back through every pass, a box shrink reading its whole boxes', () => {
    const { input, picture } = resize([50, 400], [50, 50])
    picture.region({ left: 0, top: 10, width: 50, height: 10 })
    expect(input.asked).toEqual([{ left: 0, top: 56, width: 50, height: 128 }])
  })

  it('works back through Catmull-Rom growth', () => {
    const { input, picture } = resize([10, 10], [25, 10])
    picture.region({ left: 10, top: 0, width: 10, height: 10 })
    expect(input.asked).toEqual([{ left: 1, top: 0, width: 9, height: 10 }])
  })

  it('names each region by what it reads and where it is, so the same region is the same picture', () => {
    const { picture } = resize([100, 80], [30, 40])
    const area = { left: 5, top: 5, width: 10, height: 10 }
    expect(picture.region(area).drawn.key).toBe(picture.region(area).drawn.key)
    expect(picture.region({ ...area, left: 6 }).drawn.key).not.toBe(
      picture.region(area).drawn.key,
    )
  })
})
