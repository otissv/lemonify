import { describe, expect, it } from 'vitest'

import { maskSourceIds, withMaskSourceIds } from '@/features/masks/mask'
import type { Mask } from '@/features/masks/mask'
import { maskReadsOnlyItself } from '@/features/render-engine/pictures/masked-picture'

const OLD = '2b0c1d64-6f5e-4c0f-9a51-6d1b3c9e7a41'
const NEW = '2b0c1d64-6f5e-4c0f-9a51-6d1b3c9e7a42'

const READS_IMAGE: Mask = {
  density: 100,
  steps: [
    {
      op: 'image',
      mode: 'add',
      strength: 100,
      image: {
        sourceId: OLD,
        channel: 'alpha',
        fit: 'inside',
        anchor: 'centre',
        x: 0,
        y: 0,
        scale: 100,
        rotation: 0,
      },
    },
  ],
}

const OUTER: Mask = {
  density: 100,
  steps: [
    {
      op: 'shape',
      mode: 'add',
      strength: 100,
      shape: {
        kind: 'mask',
        mask: { mask: READS_IMAGE, canvas: { width: 4, height: 4 } },
      },
    },
  ],
}

describe('the library images of a mask holding a loaded mask (masks decision 16)', () => {
  it('are those of the mask it holds, renamed with it, and keep it from being drawn by itself', () => {
    expect(maskSourceIds(OUTER)).toEqual([OLD])
    expect(
      maskSourceIds(withMaskSourceIds(OUTER, new Map([[OLD, NEW]]))),
    ).toEqual([NEW])
    expect(maskReadsOnlyItself(OUTER)).toBe(false)
  })
})
