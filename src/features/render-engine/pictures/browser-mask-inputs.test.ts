import { describe, expect, it } from 'vitest'

import { canvasFrame } from '@/features/painting/layer-space'
import type { Stroke } from '@/features/painting/stroke'
import { StrokeDraft, strokePoint } from '@/features/painting/stroke-builder'
import { paintingAt } from '@/features/render-engine/pictures/browser-mask-inputs'

const SPACE = { width: 200, height: 120 }
const CLIP: Stroke['clip'] = [
  [0, 0],
  [200, 0],
  [200, 120],
  [0, 120],
]

const SAVED: Stroke = {
  tool: 'paint',
  id: '00000000-0000-4000-8000-000000000001',
  clip: CLIP,
  colour: '#ffffff',
  brush: { size: 12, hardness: 80, opacity: 100, flow: 100, spacing: 25 },
  points: [
    [10, 10, 1],
    [150, 90, 1],
  ],
}

describe('the paintings the browser draws masks with', () => {
  it('keeps a saved painting while a stroke is painted on another mask, move after move', () => {
    const frame = canvasFrame(SPACE)
    const scales = [
      { x: 1, y: 1 },
      { x: 2.5, y: 2.5 },
    ]
    const saved = [{ stroke: SAVED, digest: 'saved-painting' }]
    const first = scales.map((scale) => paintingAt(saved, scale))
    const draft = new StrokeDraft('00000000-0000-4000-8000-000000000002', {
      tool: 'paint',
      colour: '#000000',
      size: 10,
      hardness: 70,
      opacity: 100,
      flow: 100,
      spacing: 10,
      pressure: false,
    })
    for (let move = 0; move < 40; move += 1) {
      draft.add(strokePoint({ x: 5 + move * 4, y: 60 }, 1, frame))
      const live = [
        { stroke: draft.saved(SPACE, frame), digest: `live-move-${move}` },
      ]
      for (const [index, scale] of scales.entries()) {
        paintingAt(live, scale)
        expect(paintingAt(saved, scale)).toBe(first[index])
      }
    }
  })
})
