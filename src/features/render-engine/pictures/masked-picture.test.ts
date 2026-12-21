import { describe, expect, it } from 'vitest'

import type { Stroke } from '@/features/painting/stroke'
import type { PlanMask } from '@/features/pipeline/plan/plan-steps'
import { canvasPicture } from '@/features/render-engine/pictures/fill-picture'
import { canvasFrame } from '@/features/painting/layer-space'
import { StrokeDraft, strokePoint } from '@/features/painting/stroke-builder'
import { maskCoverage } from '@/features/masks/mask-coverage'
import {
  coverageImage,
  maskedPicture,
} from '@/features/render-engine/pictures/masked-picture'
import { paintingRaster } from '@/features/render-engine/pictures/painting-raster'
import { RenderProgram } from '@/features/render-engine/programs'
import { RenderNodeKind } from '@/features/render-engine/render-graph'
import type { ImageNode, PassNode } from '@/features/render-engine/render-graph'

function NO_IMAGES(): never {
  throw new Error('This mask reads no image.')
}

const CANVAS = { width: 40, height: 20, background: '#ff0000' } as const
const LEFT_HALF: PlanMask = {
  kind: 'mask',
  mask: {
    density: 100,
    steps: [
      {
        op: 'shape',
        mode: 'add',
        strength: 100,
        shape: { kind: 'rectangle', from: [0, 0], to: [20, 20] },
      },
    ],
  },
  space: { width: 40, height: 20 },
  images: {},
}

function maskShares(
  level: number,
  area = { left: 0, top: 0, width: 10, height: 5 },
): number[] {
  const input = canvasPicture(CANVAS).at(level)
  const { nodes } = maskedPicture(input, LEFT_HALF, level, NO_IMAGES).region(
    area,
  )
  const image = nodes.find(
    (node): node is ImageNode => node.kind === RenderNodeKind.Image,
  )
  const data =
    image?.source?.kind === 'pixels'
      ? image.source.pixels.data
      : new Uint8Array()
  const shares: number[] = []
  for (let at = 0; at < data.length; at += 4) shares.push(data[at] ?? -1)
  return shares
}

describe('a masked picture in the browser (masks decision 9)', () => {
  it('mixes the picture with nothing by the mask, worked out for the region asked for', () => {
    const input = canvasPicture(CANVAS).at(0)
    const area = { left: 15, top: 0, width: 10, height: 4 }
    const { nodes, drawn } = maskedPicture(
      input,
      LEFT_HALF,
      0,
      NO_IMAGES,
    ).region(area)
    const pass = nodes.at(-1) as PassNode

    expect(pass).toMatchObject({
      kind: RenderNodeKind.Pass,
      program: RenderProgram.SelectionMix,
      width: 10,
      height: 4,
    })
    expect(pass.inputs).toHaveLength(3)
    expect(drawn).toEqual({ key: pass.key, width: 10, height: 4 })
    expect(maskShares(0, area).slice(0, 10)).toEqual([
      255, 255, 255, 255, 255, 0, 0, 0, 0, 0,
    ])
  })

  it('works the mask out at the level drawn, the canvas halved at each', () => {
    expect(maskShares(1, { left: 0, top: 0, width: 20, height: 1 })).toEqual([
      ...Array<number>(10).fill(255),
      ...Array<number>(10).fill(0),
    ])
  })

  it('gives the same keys for the same region and other keys for another mask', () => {
    const input = canvasPicture(CANVAS).at(0)
    const area = { left: 0, top: 0, width: 8, height: 8 }
    const one = maskedPicture(input, LEFT_HALF, 0, NO_IMAGES).region(area).drawn
      .key
    const again = maskedPicture(input, LEFT_HALF, 0, NO_IMAGES).region(area)
      .drawn.key
    const other = maskedPicture(
      input,
      { ...LEFT_HALF, mask: { ...LEFT_HALF.mask, density: 50 } },
      0,
      NO_IMAGES,
    ).region(area).drawn.key

    expect(again).toBe(one)
    expect(other).not.toBe(one)
  })

  it('gives other keys when the painting or an image the mask reads changes (masks decision 23)', () => {
    const input = canvasPicture(CANVAS).at(0)
    const area = { left: 0, top: 0, width: 8, height: 8 }
    const painted: PlanMask = {
      ...LEFT_HALF,
      mask: {
        density: 100,
        painting: { head: '2b0c1d64-6f5e-4c0f-9a51-6d1b3c9e7a11', count: 1 },
        steps: [{ op: 'painting' }],
      },
      painting: [],
    }
    const keyOf = (step: PlanMask): string =>
      maskedPicture(input, step, 0, NO_IMAGES).region(area).drawn.key
    const strokeOf = (digest: string) => ({
      digest,
      stroke: {
        tool: 'paint' as const,
        id: '2b0c1d64-6f5e-4c0f-9a51-6d1b3c9e7a11',
        colour: '#ffffff',
        brush: { size: 4, hardness: 100, opacity: 100, flow: 100, spacing: 10 },
        points: [[1, 1, 1] as [number, number, number]],
        clip: [
          [0, 0],
          [40, 0],
          [40, 20],
          [0, 20],
        ] satisfies Stroke['clip'],
      },
    })

    expect(keyOf({ ...painted, painting: [strokeOf('one')] })).not.toBe(
      keyOf({ ...painted, painting: [strokeOf('two')] }),
    )
    expect(keyOf({ ...LEFT_HALF, images: { a: '/one' } })).not.toBe(
      keyOf({ ...LEFT_HALF, images: { a: '/two' } }),
    )
  })

  it('refuses a region outside the picture', () => {
    const input = canvasPicture(CANVAS).at(0)
    expect(() =>
      maskedPicture(input, LEFT_HALF, 0, NO_IMAGES).region({
        left: 35,
        top: 0,
        width: 10,
        height: 2,
      }),
    ).toThrow()
  })
})

describe('a mask layer while a stroke is painted on it (masks decision 23)', () => {
  const SPACE = { width: 400, height: 200 }
  const PAINTED: PlanMask = {
    kind: 'mask',
    mask: {
      density: 100,
      painting: { head: '2b0c1d64-6f5e-4c0f-9a51-6d1b3c9e7a64', count: 1 },
      steps: [{ op: 'painting' }, { op: 'feather', radius: 2 }],
    },
    space: SPACE,
    images: {},
  }
  const NEAR = { left: 0, top: 0, width: 128, height: 128 }
  const FAR = { left: 256, top: 0, width: 128, height: 128 }

  function coverageOf(
    step: PlanMask,
    area: typeof NEAR,
  ): ImageNode | undefined {
    const input = canvasPicture({ ...SPACE, background: '#ff0000' }).at(0)
    return maskedPicture(input, step, 0, NO_IMAGES)
      .region(area)
      .nodes.find(
        (node): node is ImageNode => node.kind === RenderNodeKind.Image,
      )
  }

  it('works out again only the regions a move reached, each as working it out afresh gives', () => {
    const frame = canvasFrame(SPACE)
    const draft = new StrokeDraft('2b0c1d64-6f5e-4c0f-9a51-6d1b3c9e7a64', {
      tool: 'paint',
      colour: '#ffffff',
      size: 12,
      hardness: 80,
      opacity: 100,
      flow: 100,
      spacing: 10,
      pressure: false,
    })
    const farKeys = new Set<string>()
    for (let move = 0; move < 30; move += 1) {
      draft.add(strokePoint({ x: 10 + move * 3, y: 40 + move }, 1, frame))
      const live = draft.saved(SPACE, frame)
      const drawing = {
        ...PAINTED,
        painting: [{ stroke: live, digest: `move-${move}` }],
      }
      const painting = paintingRaster([structuredClone(live)], { x: 1, y: 1 })
      for (const area of [NEAR, FAR]) {
        const drawn = coverageOf(drawing, area)
        const afresh = coverageImage(
          maskCoverage(
            PAINTED.mask,
            SPACE,
            { images: new Map(), painting },
            { x: 1, y: 1 },
            {
              left: area.left,
              top: area.top,
              right: area.left + area.width,
              bottom: area.top + area.height,
            },
          ),
          area,
          'afresh',
        )
        expect(drawn?.source).toEqual(
          afresh.kind === RenderNodeKind.Image ? afresh.source : undefined,
        )
        if (area === FAR && drawn !== undefined) farKeys.add(drawn.key)
      }
    }
    expect(farKeys.size).toBe(1)
  })
})
