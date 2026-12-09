import { describe, expect, it } from 'vitest'

import { clippedPicture } from '@/features/render-engine/pictures/clipped-picture'
import { canvasPicture } from '@/features/render-engine/pictures/fill-picture'
import { RenderProgram } from '@/features/render-engine/programs'
import { RenderNodeKind } from '@/features/render-engine/render-graph'
import type { PassNode } from '@/features/render-engine/render-graph'

const RED = { width: 40, height: 20, background: '#ff0000' } as const
const BLUE = { ...RED, background: '#0000ff' } as const
const GREEN = { ...RED, background: '#00ff00' } as const

describe('a clipped picture in the browser (masks decision 14)', () => {
  it('mixes the picture with the base and the clipped picture by the alpha of the base drawn alone', () => {
    const withBase = canvasPicture(RED).at(0)
    const after = canvasPicture(BLUE).at(0)
    const alone = canvasPicture(GREEN).at(0)
    const area = { left: 4, top: 2, width: 10, height: 6 }

    const { nodes, drawn } = clippedPicture(withBase, after, alone).region(area)
    const pass = nodes.at(-1) as PassNode

    expect(pass).toMatchObject({
      kind: RenderNodeKind.Pass,
      program: RenderProgram.ClipMix,
      inputs: [
        withBase.region(area).drawn.key,
        after.region(area).drawn.key,
        alone.region(area).drawn.key,
      ],
      uniforms: [],
      width: 10,
      height: 6,
    })
    expect(drawn).toEqual({ key: pass.key, width: 10, height: 6 })
  })

  it('keys a region by all three pictures', () => {
    const area = { left: 0, top: 0, width: 8, height: 8 }
    const red = canvasPicture(RED).at(0)
    const blue = canvasPicture(BLUE).at(0)
    const green = canvasPicture(GREEN).at(0)

    expect(clippedPicture(red, blue, green).region(area).drawn.key).not.toBe(
      clippedPicture(red, blue, red).region(area).drawn.key,
    )
  })

  it('stretches the pictures before to the size the steps left, as the server does (masks decision 23)', () => {
    const small = canvasPicture({ ...RED, width: 20 }).at(0)
    const red = canvasPicture(RED).at(0)

    const clipped = clippedPicture(red, small, red)

    expect(clipped.drawn).toEqual(small.drawn)
    const { nodes } = clipped.region({ left: 0, top: 0, width: 20, height: 4 })
    expect(nodes.at(-1)).toMatchObject({
      program: RenderProgram.ClipMix,
      width: 20,
      height: 4,
    })
    expect(
      nodes.some(
        (node) =>
          node.kind === RenderNodeKind.Pass &&
          node.program !== RenderProgram.ClipMix,
      ),
    ).toBe(true)
  })
})
