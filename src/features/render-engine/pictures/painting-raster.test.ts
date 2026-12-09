import { describe, expect, it } from 'vitest'

import type { Stroke } from '@/features/painting/stroke'
import type { PaintScale } from '@/features/painting/stroke-geometry'
import { canvasFrame } from '@/features/painting/layer-space'
import { StrokeDraft, strokePoint } from '@/features/painting/stroke-builder'
import { growthOf } from '@/features/painting/stroke-growth'
import { livePainting } from '@/features/render-engine/pictures/live-painting'
import { paintingRaster } from '@/features/render-engine/pictures/painting-raster'
import { compareWithSharp } from '@/features/render-engine/parity'
import type { ParityResult } from '@/features/render-engine/parity'
import { renderPainting } from '@/server/tools/paint-renderer'

/** The canvas the engines' painting parity checks paint on. */
const CANVAS = { width: 320, height: 240 }
const CLIP: Stroke['clip'] = [
  [0, 0],
  [120, 0],
  [120, 80],
  [0, 80],
]

function stroke(
  index: number,
  colour: string,
  brush: { size: number; hardness: number; opacity: number; flow: number },
  points: Array<[number, number, number]>,
): Stroke {
  return {
    tool: 'paint',
    id: `00000000-0000-4000-8000-${String(index).padStart(12, '0')}`,
    clip: CLIP,
    colour,
    brush: { ...brush, spacing: 25 },
    points,
  }
}

const STROKES: Stroke[] = [
  stroke(1, '#000000', { size: 24, hardness: 80, opacity: 100, flow: 100 }, [
    [10, 10, 1],
    [70, 50, 1],
    [110, 20, 0.6],
  ]),
  stroke(2, '#808080', { size: 6, hardness: 0, opacity: 60, flow: 40 }, [
    [5, 70, 1],
    [115, 60, 1],
  ]),
  stroke(3, '#ffffff', { size: 3, hardness: 100, opacity: 100, flow: 100 }, [
    [20, 40, 1],
    [100, 40, 1],
  ]),
]

/** A painting placed on the clear canvas it lies over at `scale`, as the parity checks compare whole pictures. */
function onCanvas(
  painting: { width: number; height: number; data: Uint8Array },
  left: number,
  top: number,
  scale: PaintScale,
): { width: number; height: number; data: Uint8Array<ArrayBuffer> } {
  const width = Math.ceil(CANVAS.width * scale.x)
  const height = Math.ceil(CANVAS.height * scale.y)
  const data = new Uint8Array(width * height * 4)
  for (let row = 0; row < painting.height; row += 1)
    for (let column = 0; column < painting.width; column += 1) {
      const x = left + column
      const y = top + row
      if (x < 0 || y < 0 || x >= width || y >= height) continue
      const from = (row * painting.width + column) * 4
      data.set(painting.data.subarray(from, from + 4), (y * width + x) * 4)
    }
  return { width, height, data }
}

/** The painting drawn here against the server's, by the parity rule every browser step keeps (decision 16 of the browser preview to-do). */
async function parity(
  strokes: ReadonlyArray<Stroke>,
  scale: PaintScale,
): Promise<ParityResult> {
  const server = await renderPainting(
    strokes.map((each, index) => ({ stroke: each, digest: String(index) })),
    scale,
  )
  const browser = paintingRaster(strokes, scale)
  if (server === undefined) throw new Error('The server drew nothing.')
  expect({ left: browser.left, top: browser.top }).toEqual({
    left: server.left,
    top: server.top,
  })
  return compareWithSharp(
    onCanvas(browser, browser.left, browser.top, scale),
    onCanvas(server.image, server.left, server.top, scale),
  )
}

function expectParity(result: ParityResult): void {
  expect(
    result,
    `${result.withinShare} within, ${result.worstDifference} at worst`,
  ).toMatchObject({ sameSize: true, passes: true })
}

describe('a mask painting drawn in the browser (masks decisions 9 and 23)', () => {
  it('matches the server at full size, with hard, soft and small brushes', async () => {
    expectParity(await parity(STROKES, { x: 1, y: 1 }))
  })

  it('matches the server at half size', async () => {
    expectParity(await parity(STROKES, { x: 0.5, y: 0.5 }))
  })

  it('matches the server past a group of sixteen strokes, where the painting is rounded', async () => {
    const many: Stroke[] = []
    for (let index = 0; index < 20; index += 1)
      many.push(
        stroke(
          10 + index,
          index % 2 === 0 ? '#202020' : '#e0e0e0',
          { size: 10, hardness: 50, opacity: 70, flow: 80 },
          [
            [5 + index * 5, 5, 1],
            [10 + index * 5, 75, 1],
          ],
        ),
      )
    expectParity(await parity(many, { x: 1, y: 1 }))
  })

  it('draws nothing for no strokes, and refuses a stroke a mask cannot hold', () => {
    expect(paintingRaster([], { x: 1, y: 1 })).toMatchObject({
      width: 0,
      height: 0,
    })
    expect(() =>
      paintingRaster([{ ...STROKES[0], tool: 'eraser' } as Stroke], {
        x: 1,
        y: 1,
      }),
    ).toThrow(/plain brush strokes/)
  })
})

describe('a stroke being painted on a mask, drawn at each move (masks decision 23)', () => {
  const PAINTED_ON = { width: 320, height: 240 }
  const frame = canvasFrame(PAINTED_ON)

  function drawnMoveByMove(
    settings: { size: number; hardness: number; spacing: number },
    scale: PaintScale,
  ): void {
    const draft = new StrokeDraft('00000000-0000-4000-8000-000000000009', {
      tool: 'paint',
      colour: '#ffffff',
      opacity: 100,
      flow: 80,
      pressure: false,
      ...settings,
    })
    const under = paintingRaster(STROKES, scale)
    for (let move = 0; move < 60; move += 1) {
      draft.add(
        strokePoint(
          { x: 10 + move * 4.8, y: 120 + Math.sin(move / 8) * 80 },
          1,
          frame,
        ),
      )
      const live = draft.saved(PAINTED_ON, frame)
      if (move % 10 !== 0 && move !== 59) {
        paintingRaster([live], scale, under)
        continue
      }
      const kept = paintingRaster([live], scale, under)
      const whole = paintingRaster([structuredClone(live)], scale, under)
      expect(kept).toEqual(whole)
    }
  }

  it('keeps the dabs that stay from one move to the next, and gives the same pixels as the whole stroke drawn afresh', () => {
    drawnMoveByMove({ size: 24, hardness: 60, spacing: 10 }, { x: 1, y: 1 })
  })

  it('works out only what each move changed on the painting under it, and gives the same pixels as drawing it all afresh', () => {
    for (const scale of [
      { x: 1, y: 1 },
      { x: 0.5, y: 0.75 },
    ]) {
      const draft = new StrokeDraft('00000000-0000-4000-8000-00000000000a', {
        tool: 'paint',
        colour: '#ffffff',
        size: 18,
        hardness: 50,
        opacity: 70,
        flow: 90,
        spacing: 10,
        pressure: false,
      })
      for (let move = 0; move < 45; move += 1) {
        draft.add(
          strokePoint(
            { x: 300 - move * 6.4, y: 30 + move * 4 + Math.cos(move / 5) * 12 },
            1,
            frame,
          ),
        )
        const live = draft.saved(PAINTED_ON, frame)
        const line = growthOf(live)?.line
        if (line === undefined)
          throw new Error('A stroke being drawn says how it grew.')
        const drawn = livePainting(
          STROKES,
          live,
          line,
          scale,
          { left: 0, top: 0, width: 0, height: 0, data: new Uint8Array() },
          'saved',
        )
        if (move % 11 !== 0 && move !== 44) continue
        expect(drawn).toEqual(
          paintingRaster([...STROKES, structuredClone(live)], scale),
        )
      }
    }
  })

  it('does the same for a small brush, at another scale', () => {
    drawnMoveByMove(
      { size: 5, hardness: 100, spacing: 25 },
      { x: 0.5, y: 0.75 },
    )
  })
})
