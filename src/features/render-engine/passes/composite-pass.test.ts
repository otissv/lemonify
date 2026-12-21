import { describe, expect, it } from 'vitest'

import { compositePass } from '@/features/render-engine/passes/composite-pass'
import { RenderProgram } from '@/features/render-engine/programs'

const BASE = { key: 'base', width: 40, height: 30 }
const LAYER = { key: 'layer', width: 10, height: 50 }

describe('compositePass', () => {
  it('puts the layer on the picture where it lands, faded and blended, at the size of the picture', () => {
    const pass = compositePass(BASE, LAYER, {
      at: { left: -3, top: 7 },
      opacity: 40,
      blend: 'soft-light',
    })
    expect(pass).toMatchObject({
      program: RenderProgram.Composite,
      inputs: ['base', 'layer'],
      uniforms: [-3, 7, 0.4, 9],
      width: 40,
      height: 30,
    })
  })

  it('blends normally as libvips composites over', () => {
    const pass = compositePass(BASE, LAYER, {
      at: { left: 0, top: 0 },
      opacity: 100,
      blend: 'normal',
    })
    expect(pass.uniforms).toEqual([0, 0, 1, 0])
  })

  it('names the result by both pictures and how the layer is put on', () => {
    const settings = {
      at: { left: 0, top: 0 },
      opacity: 100,
      blend: 'normal',
    } as const
    const key = compositePass(BASE, LAYER, settings).key
    expect(compositePass(BASE, LAYER, settings).key).toBe(key)
    expect(
      compositePass(BASE, LAYER, { ...settings, opacity: 99 }).key,
    ).not.toBe(key)
    expect(
      compositePass(BASE, { ...LAYER, key: 'other' }, settings).key,
    ).not.toBe(key)
  })
})
