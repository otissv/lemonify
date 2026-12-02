import { describe, expect, it } from 'vitest'

import {
  tiledImage,
  tileKey,
  tileOfKey,
} from '@/features/render-engine/pictures/tiled-image'
import { RenderProgram } from '@/features/render-engine/programs'
import { RenderNodeKind } from '@/features/render-engine/render-graph'

const IMAGE = tiledImage({ key: 'img', size: { width: 1300, height: 700 } })

describe('an image kept as a tile pyramid (decisions 4 and 27 of the browser preview to-do)', () => {
  it('is drawn at a level from that level’s tiles, the size the level is', () => {
    expect(IMAGE.size).toEqual({ width: 1300, height: 700 })
    expect(IMAGE.at(0).drawn).toEqual({ width: 1300, height: 700 })
    expect(IMAGE.at(1).drawn).toEqual({ width: 650, height: 350 })
  })

  it('names each tile by the image and the tile, and sends it only if the engine asks', () => {
    expect(tileKey('img', { level: 1, column: 2, row: 0 })).toBe('img@1_2_0')
    const region = IMAGE.at(0).region({
      left: 0,
      top: 0,
      width: 512,
      height: 512,
    })
    expect(region.nodes).toEqual([
      { kind: RenderNodeKind.Image, key: 'img@0_0_0' },
    ])
    expect(region.drawn).toEqual({ key: 'img@0_0_0', width: 512, height: 512 })
  })

  it('reads the image and the tile back from a tile’s key, and nothing from a key that is not one', () => {
    expect(tileOfKey('image:/a@b@1_2_0')).toEqual({
      imageKey: 'image:/a@b',
      tile: { level: 1, column: 2, row: 0 },
    })
    expect(tileOfKey('image:/a')).toBeUndefined()
    expect(tileOfKey('image:/a@x_y_z')).toBeUndefined()
  })

  it('draws a region that is a whole tile cut at the edge as that tile', () => {
    const region = IMAGE.at(1).region({
      left: 512,
      top: 0,
      width: 138,
      height: 350,
    })
    expect(region.drawn.key).toBe('img@1_1_0')
  })

  it('puts a region across tiles together from the part of each it covers', () => {
    const region = IMAGE.at(0).region({
      left: 500,
      top: 500,
      width: 100,
      height: 100,
    })
    const mosaic = region.nodes.at(-1)
    expect(region.nodes.slice(0, -1)).toEqual([
      { kind: RenderNodeKind.Image, key: 'img@0_0_0' },
      { kind: RenderNodeKind.Image, key: 'img@0_1_0' },
      { kind: RenderNodeKind.Image, key: 'img@0_0_1' },
      { kind: RenderNodeKind.Image, key: 'img@0_1_1' },
    ])
    expect(mosaic).toEqual({
      kind: RenderNodeKind.Mosaic,
      key: region.drawn.key,
      width: 100,
      height: 100,
      pieces: [
        {
          input: 'img@0_0_0',
          region: { left: 500, top: 500, width: 12, height: 12 },
          at: { left: 0, top: 0 },
        },
        {
          input: 'img@0_1_0',
          region: { left: 0, top: 500, width: 88, height: 12 },
          at: { left: 12, top: 0 },
        },
        {
          input: 'img@0_0_1',
          region: { left: 500, top: 0, width: 12, height: 88 },
          at: { left: 0, top: 12 },
        },
        {
          input: 'img@0_1_1',
          region: { left: 0, top: 0, width: 88, height: 88 },
          at: { left: 12, top: 12 },
        },
      ],
    })
    expect(
      IMAGE.at(0).region({ left: 500, top: 500, width: 100, height: 100 }).drawn
        .key,
    ).toBe(region.drawn.key)
    expect(
      IMAGE.at(0).region({ left: 501, top: 500, width: 100, height: 100 }).drawn
        .key,
    ).not.toBe(region.drawn.key)
  })

  it('shrinks its smallest level for a level past the pyramid’s', () => {
    const picture = IMAGE.at(3)
    expect(picture.drawn).toEqual({ width: 163, height: 88 })
    const region = picture.region({ left: 0, top: 0, width: 163, height: 88 })
    expect(region.nodes[0]).toEqual({
      kind: RenderNodeKind.Image,
      key: 'img@2_0_0',
    })
    expect(
      region.nodes
        .slice(1)
        .map((node) => (node.kind === 'pass' ? node.program : node.kind)),
    ).toEqual([RenderProgram.Resample, RenderProgram.Resample])
  })
})
