import { describe, expect, it } from 'vitest'

import { DEFAULT_LAYER_SETTINGS } from '@/features/pipeline/layer'
import type { LayerSettings } from '@/features/pipeline/layer'
import { placeLayer } from '@/features/render-engine/pictures/placed-layer'
import {
  ColourEncoding,
  RenderProgram,
} from '@/features/render-engine/programs'
import type {
  PassNode,
  RenderNode,
} from '@/features/render-engine/render-graph'
import {
  recordedKey,
  recordingLeveledPicture,
  recordingPicture,
} from '@/features/render-engine/testing/recording-picture'

function settings(changes: Partial<LayerSettings>): LayerSettings {
  return { ...DEFAULT_LAYER_SETTINGS, fit: 'original', ...changes }
}

function passes(nodes: ReadonlyArray<RenderNode>): PassNode[] {
  const found: PassNode[] = []
  for (const node of nodes) if (node.kind === 'pass') found.push(node)
  return found
}

function whole(width: number, height: number) {
  return { left: 0, top: 0, width, height }
}

describe('a layer placed on a picture, as the server composites it', () => {
  it('puts an image that keeps its size straight on, where its anchor and offsets place it', () => {
    const canvas = recordingPicture('canvas', { width: 40, height: 30 })
    const image = recordingLeveledPicture('image', { width: 10, height: 10 })
    const placed = placeLayer(
      canvas,
      image,
      settings({ x: 2, y: -1, opacity: 50, blend: 'screen' }),
      0,
    )

    const region = placed.region(whole(40, 30))

    expect(
      passes(region.nodes).map((pass) => [
        pass.program,
        pass.inputs,
        pass.uniforms,
      ]),
    ).toEqual([
      [
        RenderProgram.Composite,
        [
          recordedKey('canvas', whole(40, 30)),
          recordedKey('image@0', whole(10, 10)),
        ],
        [17, 9, 0.5, 2],
      ],
    ])
    expect(region.drawn).toEqual({
      key: region.nodes.at(-1)?.key,
      width: 40,
      height: 30,
    })
    expect(placed.drawn).toEqual({ width: 40, height: 30 })
    expect(placed.size).toEqual({ width: 40, height: 30 })
  })

  it('draws a region the layer does not reach as the picture under it', () => {
    const canvas = recordingPicture('canvas', { width: 40, height: 30 })
    const image = recordingLeveledPicture('image', { width: 10, height: 10 })
    const placed = placeLayer(canvas, image, settings({ x: 2, y: -1 }), 0)

    const region = placed.region(whole(10, 10))

    expect(region).toEqual({
      nodes: [],
      drawn: {
        key: recordedKey('canvas', whole(10, 10)),
        width: 10,
        height: 10,
      },
    })
  })

  it('reads only the part of the layer over a region, put where that part lands in it', () => {
    const canvas = recordingPicture('canvas', { width: 40, height: 30 })
    const image = recordingLeveledPicture('image', { width: 10, height: 10 })
    const placed = placeLayer(canvas, image, settings({ x: 2, y: -1 }), 0)

    const region = placed.region({ left: 20, top: 10, width: 10, height: 10 })

    expect(passes(region.nodes)).toMatchObject([
      {
        inputs: [
          recordedKey('canvas', { left: 20, top: 10, width: 10, height: 10 }),
          recordedKey('image@0', { left: 3, top: 1, width: 7, height: 9 }),
        ],
        uniforms: [0, 0, 1, 0],
      },
    ])
  })

  it('sizes the image by its fit and scale, then turns it, kept premultiplied between the two as in one Sharp pipeline', () => {
    const canvas = recordingPicture('canvas', { width: 40, height: 30 })
    const image = recordingLeveledPicture('image', { width: 10, height: 20 })
    const drawn = passes(
      placeLayer(
        canvas,
        image,
        settings({ scale: 50, rotation: 90 }),
        0,
      ).region(whole(40, 30)).nodes,
    )
    expect(drawn.map((pass) => pass.program)).toEqual([
      RenderProgram.Resample,
      RenderProgram.Resample,
      RenderProgram.Rotate,
      RenderProgram.Composite,
    ])
    expect(drawn[1]?.uniforms[3]).toBe(ColourEncoding.Premultiplied)
    expect(drawn[2]?.uniforms[4]).toBe(ColourEncoding.Premultiplied)
    expect([drawn[2]?.width, drawn[2]?.height]).toEqual([10, 5])
    expect(drawn[3]?.uniforms.slice(0, 2)).toEqual([15, 12])
  })

  it('turns an image that keeps its size from its straight pixels', () => {
    const canvas = recordingPicture('canvas', { width: 40, height: 30 })
    const image = recordingLeveledPicture('image', { width: 10, height: 20 })
    const drawn = passes(
      placeLayer(canvas, image, settings({ rotation: -90 }), 0).region(
        whole(40, 30),
      ).nodes,
    )
    expect(drawn.map((pass) => pass.program)).toEqual([
      RenderProgram.Rotate,
      RenderProgram.Composite,
    ])
    expect(drawn[0]?.uniforms[4]).toBe(ColourEncoding.Straight)
  })

  it('places by full-size geometry, then draws at the level’s scale', () => {
    const canvas = recordingPicture(
      'canvas',
      { width: 200, height: 150 },
      { width: 400, height: 300 },
    )
    const image = recordingLeveledPicture('image', { width: 100, height: 100 })
    const drawn = passes(
      placeLayer(canvas, image, settings({ x: 10, y: 20 }), 1).region(
        whole(200, 150),
      ).nodes,
    )
    expect(drawn.at(-1)?.uniforms.slice(0, 2)).toEqual([80, 60])
    expect(drawn.at(-2)).toMatchObject({ width: 50, height: 50 })
  })

  it('draws a smaller view from the smallest level of the image with as many pixels as it needs', () => {
    const canvas = recordingPicture(
      'canvas',
      { width: 1000, height: 750 },
      { width: 4000, height: 3000 },
    )
    const image = recordingLeveledPicture('image', {
      width: 4000,
      height: 4000,
    })
    placeLayer(canvas, image, settings({ scale: 50 }), 2).region(
      whole(1000, 750),
    )
    expect(image.levels).toEqual([3])
  })

  it('draws at full size from the image itself, as the server does, however much it shrinks it', () => {
    const canvas = recordingPicture('canvas', { width: 400, height: 300 })
    const image = recordingLeveledPicture('image', {
      width: 4000,
      height: 4000,
    })
    placeLayer(canvas, image, settings({ scale: 5 }), 0).region(whole(400, 300))
    expect(image.levels).toEqual([0])
  })

  it('is the picture itself when none of the layer is over it', () => {
    const canvas = recordingPicture('canvas', { width: 40, height: 30 })
    const image = recordingLeveledPicture('image', { width: 10, height: 10 })
    expect(placeLayer(canvas, image, settings({ x: 100 }), 0)).toBe(canvas)
  })

  it('turns a layer drawn smaller than full size one level finer, then shrinks it, as the server turns before its picture is shrunk (decision 26)', () => {
    const canvas = recordingPicture(
      'canvas',
      { width: 200, height: 150 },
      { width: 400, height: 300 },
    )
    const image = recordingLeveledPicture('image', { width: 100, height: 80 })
    const turned = placeLayer(canvas, image, settings({ rotation: 30 }), 1)
    const straight = placeLayer(
      canvas,
      recordingLeveledPicture('image', { width: 100, height: 80 }),
      settings({}),
      1,
    )

    const programs = passes(turned.region(whole(200, 150)).nodes).map(
      (pass) => pass.program,
    )

    expect(
      programs.filter((program) => program === RenderProgram.Rotate).length,
    ).toBeGreaterThan(0)
    expect(programs.at(-2)).toBe(RenderProgram.Resample)
    expect(programs.at(-1)).toBe(RenderProgram.Composite)
    expect(
      passes(straight.region(whole(200, 150)).nodes).some(
        (pass) => pass.program === RenderProgram.Rotate,
      ),
    ).toBe(false)
  })
})
