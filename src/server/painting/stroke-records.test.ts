import { describe, expect, it } from 'vitest'

import type { Stroke } from '@/features/painting/stroke'
import { brushStroke } from '@/test/strokes'
import {
  paintingHeads,
  reachableStrokeIds,
  storedStroke,
} from './stroke-records'

const A = '11111111-1111-4111-8111-111111111111'
const B = '22222222-2222-4222-8222-222222222222'
const C = '33333333-3333-4333-8333-333333333333'

function stroke(id: string): Extract<Stroke, { tool: 'paint' }> {
  return {
    id,
    tool: 'paint',
    colour: '#ff0000',
    brush: { size: 10, hardness: 100, opacity: 100, flow: 100, spacing: 10 },
    points: Array.from({ length: 30 }, (_, index): [number, number, number] => [
      index,
      2 * index,
      1,
    ]),
    clip: [
      [0, 0],
      [100, 0],
      [100, 100],
      [0, 100],
    ],
  }
}

describe('storedStroke', () => {
  it('simplifies the points, follows its parent and counts its bytes', () => {
    const first = storedStroke(stroke(A), null)
    const second = storedStroke(stroke(B), first)

    expect(first).toMatchObject({ id: A, parentId: null, position: 1 })
    expect(brushStroke(first.stroke).points).toEqual([
      [0, 0, 1],
      [29, 58, 1],
    ])
    expect(first.bytes).toBe(Buffer.byteLength(JSON.stringify(first.stroke)))
    expect(second).toMatchObject({ id: B, parentId: A, position: 2 })
  })

  it('names everything painted up to it by content, so the same strokes give the same digest and any change gives another', () => {
    const first = storedStroke(stroke(A), null)
    const again = storedStroke(stroke(A), null)
    const other = storedStroke({ ...stroke(A), colour: '#00ff00' }, null)

    expect(first.digest).toMatch(/^[0-9a-f]{64}$/)
    expect(again.digest).toBe(first.digest)
    expect(other.digest).not.toBe(first.digest)
    expect(storedStroke(stroke(B), first).digest).not.toBe(
      storedStroke(stroke(B), other).digest,
    )
  })
})

describe('paintingHeads', () => {
  it('finds the newest stroke of every painting, at any depth of a pipeline or a patch', () => {
    const value = {
      steps: [
        { kind: 'pixel-layer', painting: { head: A, count: 1 } },
        {
          kind: 'group',
          steps: [{ kind: 'pixel-layer', painting: { head: B, count: 4 } }],
        },
      ],
      inverse: { type: 'set-painting', painting: { head: C, count: 2 } },
      forward: { type: 'set-painting', painting: null },
    }

    expect([...paintingHeads(value)].sort()).toEqual([A, B, C])
  })

  it('leaves out the painting of an applied mask, which carries its strokes itself, as a quick mask in a selection does', () => {
    const quickMask = {
      mask: {
        density: 100,
        steps: [{ op: 'painting' }],
        painting: { head: C, count: 1 },
      },
      painting: [stroke(C)],
      canvas: { width: 100, height: 100 },
    }
    const value = {
      kind: 'pixel-layer',
      painting: { head: A, count: 1 },
      selection: {
        steps: [
          {
            op: 'shape',
            mode: 'add',
            strength: 100,
            shape: { kind: 'mask', mask: quickMask },
          },
        ],
      },
    }

    expect([...paintingHeads(value)]).toEqual([A])
  })
})

describe('reachableStrokeIds', () => {
  it('keeps every stroke on the way back from the heads, and nothing else', () => {
    const strokes = [
      { id: A, parentId: null },
      { id: B, parentId: A },
      { id: C, parentId: A },
    ]

    expect([...reachableStrokeIds(strokes, [B])].sort()).toEqual([A, B])
    expect(reachableStrokeIds(strokes, []).size).toBe(0)
  })
})
