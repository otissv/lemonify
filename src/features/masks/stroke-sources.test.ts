import { describe, expect, it } from 'vitest'

import { withStrokeSourceIds } from '@/features/masks/stroke-sources'
import type { Stroke } from '@/features/painting/stroke'

const OLD = '2b0c1d64-6f5e-4c0f-9a51-6d1b3c9e7a51'
const NEW = '2b0c1d64-6f5e-4c0f-9a51-6d1b3c9e7a52'
const CLIP: Stroke['clip'] = [
  [0, 0],
  [1, 0],
  [1, 1],
  [0, 1],
]

describe('renaming the library images a stroke reads (masks decision 15)', () => {
  it('renames those of an applied mask, and leaves any other stroke as it is', () => {
    const applied: Stroke = {
      tool: 'clear',
      id: '2b0c1d64-6f5e-4c0f-9a51-6d1b3c9e7a53',
      clip: CLIP,
      mask: {
        mask: {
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
        },
        canvas: { width: 4, height: 4 },
      },
    }
    const plain: Stroke = {
      tool: 'clear',
      id: '2b0c1d64-6f5e-4c0f-9a51-6d1b3c9e7a54',
      clip: CLIP,
    }
    const ids = new Map([[OLD, NEW]])

    expect(withStrokeSourceIds(applied, ids)).toMatchObject({
      mask: { mask: { steps: [{ image: { sourceId: NEW } }] } },
    })
    expect(withStrokeSourceIds(plain, ids)).toBe(plain)
  })
})
