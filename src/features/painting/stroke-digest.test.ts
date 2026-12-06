import { describe, expect, it } from 'vitest'

import { paintedStroke } from '@/features/painting/stroke-digest'
import { StrokeSchema } from '@/features/painting/stroke'
import type { Stroke } from '@/features/painting/stroke'
import { storedStroke } from '@/server/painting/stroke-records'

function stroke(id: string, x: number): Stroke {
  return {
    id,
    tool: 'paint',
    colour: '#ff0000',
    brush: { size: 10, hardness: 100, opacity: 100, flow: 100, spacing: 10 },
    points: Array.from({ length: 30 }, (_, index): [number, number, number] => [
      x + index,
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

describe('a stroke the browser adds to a painting it holds', () => {
  it('is saved and digested exactly as the server stores it, so render keys agree', async () => {
    const first = storedStroke(
      stroke('11111111-1111-4111-8111-111111111111', 0),
      null,
    )
    const second = storedStroke(
      stroke('22222222-2222-4222-8222-222222222222', 5),
      first,
    )

    const browserFirst = await paintedStroke(
      stroke('11111111-1111-4111-8111-111111111111', 0),
      undefined,
    )
    const browserSecond = await paintedStroke(
      stroke('22222222-2222-4222-8222-222222222222', 5),
      browserFirst,
    )

    expect(browserFirst).toEqual({ stroke: first.stroke, digest: first.digest })
    expect(browserSecond).toEqual({
      stroke: second.stroke,
      digest: second.digest,
    })
  })

  it('digests the same whatever order its fields were written in, as the server parses it', async () => {
    const written = stroke('33333333-3333-4333-8333-333333333333', 0)
    if (written.tool !== 'paint')
      throw new Error('The stroke is a paint stroke.')
    const { id, points, clip, ...rest } = written
    const drawn: Stroke = { ...rest, id, points, clip }
    const stored = storedStroke(StrokeSchema.parse(drawn), null)

    const browser = await paintedStroke(drawn, undefined)

    expect(browser.digest).toBe(stored.digest)
    expect(JSON.stringify(browser.stroke)).toBe(JSON.stringify(stored.stroke))
  })
})
