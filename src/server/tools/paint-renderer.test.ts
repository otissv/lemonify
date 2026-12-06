// @vitest-environment node
import { describe, expect, it } from 'vitest'

import type { BrushStroke, Stroke } from '@/features/painting/stroke'
import { storedStroke } from '../painting/stroke-records.ts'
import type { StrokeRecord } from '../painting/stroke-records.ts'
import { CHECKPOINT_EVERY } from '@/features/painting/stroke-groups'
import type { Selection } from '@/features/painting/selection'

import { renderPainting } from './paint-renderer.ts'
import type {
  PaintCheckpoints,
  PaintRaster,
  PaintStroke,
} from './paint-renderer.ts'

const WIDE: Stroke['clip'] = [
  [-1000, -1000],
  [1000, -1000],
  [1000, 1000],
  [-1000, 1000],
]

function paint(
  id: number,
  points: BrushStroke['points'],
  overrides: Partial<Extract<Stroke, { tool: 'paint' }>> = {},
): Stroke {
  return {
    id: `00000000-0000-4000-8000-${id.toString().padStart(12, '0')}`,
    tool: 'paint',
    colour: '#ff0000',
    brush: { size: 6, hardness: 100, opacity: 100, flow: 100, spacing: 10 },
    points,
    clip: WIDE,
    ...overrides,
  }
}

function smear(
  id: number,
  points: BrushStroke['points'],
  strength = 80,
): Stroke {
  return {
    id: `00000000-0000-4000-8000-${id.toString().padStart(12, '0')}`,
    tool: 'smudge',
    strength,
    brush: { size: 8, hardness: 50, spacing: 10 },
    points,
    clip: WIDE,
  }
}

function sample(
  id: number,
  tool: 'clone' | 'heal',
  points: BrushStroke['points'],
  offset: [number, number],
): Stroke {
  return {
    id: `00000000-0000-4000-8000-${id.toString().padStart(12, '0')}`,
    tool,
    brush: { size: 6, hardness: 100, opacity: 100, flow: 100, spacing: 10 },
    offset,
    sampling: 'before',
    points,
    clip: WIDE,
  }
}

function eraser(id: number, points: BrushStroke['points']): Stroke {
  return {
    id: `00000000-0000-4000-8000-${id.toString().padStart(12, '0')}`,
    tool: 'eraser',
    brush: { size: 6, hardness: 100, opacity: 100, flow: 100, spacing: 10 },
    points,
    clip: WIDE,
  }
}

function chain(strokes: ReadonlyArray<Stroke>): PaintStroke[] {
  const records: StrokeRecord[] = []
  let parent: StrokeRecord | null = null
  for (const stroke of strokes) {
    parent = storedStroke(stroke, parent)
    records.push(parent)
  }
  return records.map(({ stroke, digest }) => ({ stroke, digest }))
}

/** The RGBA of the pixel at x, y of the canvas the raster sits on, or transparent off the raster. */
function pixel(
  raster: PaintRaster | undefined,
  x: number,
  y: number,
): number[] {
  if (raster === undefined) return [0, 0, 0, 0]
  const at = { x: x - raster.left, y: y - raster.top }
  const { image } = raster
  if (at.x < 0 || at.y < 0 || at.x >= image.width || at.y >= image.height)
    return [0, 0, 0, 0]
  const index = (at.y * image.width + at.x) * 4
  return [...image.data.subarray(index, index + 4)]
}

function solidRaster(
  width: number,
  height: number,
  colour: readonly [number, number, number, number],
  left: number,
  top: number,
): PaintRaster {
  const data = Buffer.alloc(width * height * 4)
  for (let at = 0; at < data.length; at += 4) data.set(colour, at)
  return { image: { data, width, height }, left, top }
}

const LINE: BrushStroke['points'] = [
  [10, 20, 1],
  [60, 20, 1],
]

class MemoryCheckpoints implements PaintCheckpoints {
  readonly saved = new Map<string, PaintRaster>()
  reads = 0

  async read(key: string): Promise<PaintRaster | undefined> {
    this.reads += 1
    const found = this.saved.get(key)
    return found === undefined
      ? undefined
      : {
          ...found,
          image: { ...found.image, data: Buffer.from(found.image.data) },
        }
  }

  async write(key: string, raster: PaintRaster): Promise<void> {
    this.saved.set(key, {
      ...raster,
      image: { ...raster.image, data: Buffer.from(raster.image.data) },
    })
  }
}

function fillOf(
  id: number,
  outline: Extract<Stroke, { tool: 'fill' }>['outline'],
  opacity = 100,
  clip: Stroke['clip'] = WIDE,
): Stroke {
  return {
    id: `00000000-0000-4000-8000-${id.toString().padStart(12, '0')}`,
    tool: 'fill',
    colour: '#00ff00',
    opacity,
    outline,
    clip,
  }
}

const SQUARE: Extract<Stroke, { tool: 'fill' }>['outline'] = [
  [20, 10],
  [40, 10],
  [40, 30],
  [20, 30],
]

describe('renderPainting with fills (agent painting decision 4)', () => {
  it('fills inside the outline with the colour, and nothing outside', async () => {
    const raster = await renderPainting(chain([fillOf(1, SQUARE)]), {
      x: 1,
      y: 1,
    })

    expect(pixel(raster, 30, 20)).toEqual([0, 255, 0, 255])
    expect(pixel(raster, 45, 20)).toEqual([0, 0, 0, 0])
    expect(pixel(raster, 30, 35)).toEqual([0, 0, 0, 0])
  })

  it('fades the fill by its opacity', async () => {
    const raster = await renderPainting(chain([fillOf(1, SQUARE, 50)]), {
      x: 1,
      y: 1,
    })

    expect(pixel(raster, 30, 20)).toEqual([0, 255, 0, 128])
  })

  it("cuts the fill to the stroke's clip", async () => {
    const half: Stroke['clip'] = [
      [0, 0],
      [30, 0],
      [30, 100],
      [0, 100],
    ]
    const raster = await renderPainting(chain([fillOf(1, SQUARE, 100, half)]), {
      x: 1,
      y: 1,
    })

    expect(pixel(raster, 25, 20)).toEqual([0, 255, 0, 255])
    expect(pixel(raster, 35, 20)).toEqual([0, 0, 0, 0])
  })

  it('lays fills and brush strokes in the order they were made', async () => {
    const raster = await renderPainting(
      chain([
        paint(1, [
          [10, 20, 1],
          [60, 20, 1],
        ]),
        fillOf(2, SQUARE),
        eraser(3, [
          [30, 12, 1],
          [30, 28, 1],
        ]),
      ]),
      { x: 1, y: 1 },
    )

    expect(pixel(raster, 12, 20)).toEqual([255, 0, 0, 255])
    expect(pixel(raster, 25, 20)).toEqual([0, 255, 0, 255])
    expect(pixel(raster, 30, 20)[3]).toBe(0)
  })

  it('gives the same picture from a checkpoint as from replaying every stroke, with fills among them', async () => {
    const strokes = chain(
      Array.from({ length: CHECKPOINT_EVERY * 2 + 3 }, (_, index) =>
        index % 3 === 1
          ? fillOf(
              index,
              [
                [index, index],
                [index + 30, index + 2],
                [index + 10, index + 25],
              ],
              70,
            )
          : paint(index, [
              [0, index * 2, 1],
              [80, index * 2 + 5, 0.4],
            ]),
      ),
    )
    const checkpoints = new MemoryCheckpoints()

    const replayed = await renderPainting(strokes, { x: 1.5, y: 1.5 })
    await renderPainting(
      strokes.slice(0, CHECKPOINT_EVERY * 2),
      { x: 1.5, y: 1.5 },
      { checkpoints },
    )
    expect(checkpoints.saved.size).toBe(2)
    const resumed = await renderPainting(
      strokes,
      { x: 1.5, y: 1.5 },
      { checkpoints },
    )

    expect(resumed?.left).toBe(replayed?.left)
    expect(resumed?.image.width).toBe(replayed?.image.width)
    expect(
      resumed?.image.data.equals(replayed?.image.data ?? Buffer.alloc(0)),
    ).toBe(true)
  })

  it("draws the fill at the layer's scale", async () => {
    const raster = await renderPainting(chain([fillOf(1, SQUARE)]), {
      x: 2,
      y: 2,
    })

    expect(pixel(raster, 60, 40)).toEqual([0, 255, 0, 255])
    expect(pixel(raster, 30, 20)).toEqual([0, 0, 0, 0])
  })
})

describe('renderPainting', () => {
  it('lays colour along the path, and nothing elsewhere', async () => {
    const raster = await renderPainting(chain([paint(1, LINE)]), { x: 1, y: 1 })

    expect(pixel(raster, 35, 20)).toEqual([255, 0, 0, 255])
    expect(pixel(raster, 35, 30)).toEqual([0, 0, 0, 0])
    expect(pixel(raster, 90, 20)).toEqual([0, 0, 0, 0])
  })

  it('erases the paint under an eraser stroke and leaves the rest', async () => {
    const raster = await renderPainting(
      chain([
        paint(1, LINE),
        eraser(2, [
          [35, 10, 1],
          [35, 30, 1],
        ]),
      ]),
      { x: 1, y: 1 },
    )

    expect(pixel(raster, 35, 20)[3]).toBe(0)
    expect(pixel(raster, 15, 20)).toEqual([255, 0, 0, 255])
  })

  it('paints over an earlier eraser stroke: strokes act in the order they were made', async () => {
    const across: BrushStroke['points'] = [
      [35, 10, 1],
      [35, 30, 1],
    ]
    const raster = await renderPainting(
      chain([
        paint(1, LINE),
        eraser(2, across),
        paint(3, across, { colour: '#0000ff' }),
      ]),
      { x: 1, y: 1 },
    )

    expect(pixel(raster, 35, 20)).toEqual([0, 0, 255, 255])
  })

  it("cuts paint off outside the stroke's clip, the canvas when it was made", async () => {
    const clip: Stroke['clip'] = [
      [0, 0],
      [30, 0],
      [30, 40],
      [0, 40],
    ]
    const raster = await renderPainting(chain([paint(1, LINE, { clip })]), {
      x: 1,
      y: 1,
    })

    expect(pixel(raster, 20, 20)[3]).toBe(255)
    expect(pixel(raster, 40, 20)[3]).toBe(0)
  })

  it("never covers more than the stroke's opacity, however often it crosses itself", async () => {
    const back: BrushStroke['points'] = [
      [10, 20, 1],
      [60, 20, 1],
      [10, 20, 1],
      [60, 20, 1],
    ]
    const raster = await renderPainting(
      chain([
        paint(1, back, {
          brush: {
            size: 6,
            hardness: 100,
            opacity: 50,
            flow: 100,
            spacing: 10,
          },
        }),
      ]),
      { x: 1, y: 1 },
    )

    expect(pixel(raster, 35, 20)[3]).toBeGreaterThanOrEqual(126)
    expect(pixel(raster, 35, 20)[3]).toBeLessThanOrEqual(129)
  })

  it('fades a soft brush toward its edge', async () => {
    const soft = { size: 20, hardness: 0, opacity: 100, flow: 100, spacing: 10 }
    const raster = await renderPainting(
      chain([paint(1, [[50, 50, 1]], { brush: soft })]),
      { x: 1, y: 1 },
    )

    expect(pixel(raster, 50, 50)[3]).toBeGreaterThan(200)
    expect(pixel(raster, 57, 50)[3]).toBeLessThan(pixel(raster, 52, 50)[3] ?? 0)
  })

  it('narrows the brush where the pen presses lightly', async () => {
    const big = { size: 20, hardness: 100, opacity: 100, flow: 100, spacing: 5 }
    const raster = await renderPainting(
      chain([
        paint(
          1,
          [
            [10, 50, 1],
            [90, 50, 0.1],
          ],
          { brush: big },
        ),
      ]),
      { x: 1, y: 1 },
    )

    expect(pixel(raster, 12, 57)[3]).toBe(255)
    expect(pixel(raster, 88, 57)[3]).toBe(0)
  })

  it("draws the strokes at the layer's scale, so the painting grows with it", async () => {
    const raster = await renderPainting(chain([paint(1, LINE)]), { x: 2, y: 2 })

    expect(pixel(raster, 70, 40)).toEqual([255, 0, 0, 255])
    expect(pixel(raster, 70, 50)[3]).toBe(0)
  })

  it('gives the same picture from a checkpoint as from replaying every stroke, and saves a checkpoint every so many strokes', async () => {
    const strokes = chain(
      Array.from({ length: CHECKPOINT_EVERY * 2 + 3 }, (_, index) =>
        index % 5 === 4
          ? eraser(index, [
              [index * 2, 0, 1],
              [index * 2, 60, 0.6],
            ])
          : paint(
              index,
              [
                [0, index * 2, 1],
                [80, index * 2 + 5, 0.4],
              ],
              {
                colour: index % 2 === 0 ? '#12ab34' : '#ab3412',
                brush: {
                  size: 7,
                  hardness: 40,
                  opacity: 80,
                  flow: 60,
                  spacing: 15,
                },
              },
            ),
      ),
    )
    const checkpoints = new MemoryCheckpoints()

    const replayed = await renderPainting(strokes, { x: 1.5, y: 1.5 })
    await renderPainting(
      strokes.slice(0, CHECKPOINT_EVERY * 2),
      { x: 1.5, y: 1.5 },
      { checkpoints },
    )
    expect(checkpoints.saved.size).toBe(2)
    const resumed = await renderPainting(
      strokes,
      { x: 1.5, y: 1.5 },
      { checkpoints },
    )

    expect(resumed?.left).toBe(replayed?.left)
    expect(resumed?.top).toBe(replayed?.top)
    expect(resumed?.image.width).toBe(replayed?.image.width)
    expect(resumed?.image.height).toBe(replayed?.image.height)
    expect(
      resumed?.image.data.equals(replayed?.image.data ?? Buffer.alloc(0)),
    ).toBe(true)
  })

  it('erases the base it is drawn on, and paints past its edge', async () => {
    const base = solidRaster(40, 40, [0, 0, 255, 255], 5, 5)
    const raster = await renderPainting(
      chain([
        eraser(1, [
          [20, 0, 1],
          [20, 60, 1],
        ]),
        paint(2, [
          [0, 40, 1],
          [80, 40, 1],
        ]),
      ]),
      { x: 1, y: 1 },
      { base },
    )

    expect(pixel(raster, 20, 20)[3]).toBe(0)
    expect(pixel(raster, 10, 20)).toEqual([0, 0, 255, 255])
    expect(pixel(raster, 70, 40)).toEqual([255, 0, 0, 255])
    expect(pixel(raster, 30, 40)).toEqual([255, 0, 0, 255])
  })

  it('leaves the base it is given unchanged', async () => {
    const base = solidRaster(40, 40, [0, 0, 255, 255], 5, 5)
    const before = Buffer.from(base.image.data)

    await renderPainting(chain([eraser(1, LINE)]), { x: 1, y: 1 }, { base })

    expect(base.image.data.equals(before)).toBe(true)
  })

  it('keeps the checkpoints of different bases apart', async () => {
    const strokes = chain(
      Array.from({ length: CHECKPOINT_EVERY }, (_, index) =>
        eraser(index, [[index * 2, 20, 1]]),
      ),
    )
    const checkpoints = new MemoryCheckpoints()
    const blue = solidRaster(40, 40, [0, 0, 255, 255], 0, 0)
    const green = solidRaster(40, 40, [0, 255, 0, 255], 0, 0)

    await renderPainting(strokes, { x: 1, y: 1 }, { checkpoints, base: blue })
    const onGreen = await renderPainting(
      strokes,
      { x: 1, y: 1 },
      { checkpoints, base: green },
    )

    expect(checkpoints.saved.size).toBe(2)
    expect(pixel(onGreen, 35, 35)).toEqual([0, 255, 0, 255])
  })

  it('smudges what is painted so far, in the order the strokes were made', async () => {
    const raster = await renderPainting(
      chain([
        paint(1, LINE),
        smear(2, [
          [35, 20, 1],
          [35, 32, 1],
        ]),
      ]),
      { x: 1, y: 1 },
    )

    expect(pixel(raster, 35, 26)[0]).toBeGreaterThan(80)
    expect(pixel(raster, 35, 26)[3]).toBeGreaterThan(80)
  })

  it('smudges colour off the edge of the image onto the layer, and leaves the base as it was', async () => {
    const base = solidRaster(20, 20, [0, 0, 255, 255], 0, 0)
    const before = Buffer.from(base.image.data)

    const raster = await renderPainting(
      chain([
        smear(1, [
          [12, 10, 1],
          [30, 10, 1],
        ]),
      ]),
      { x: 1, y: 1 },
      { base },
    )

    expect(base.image.data.equals(before)).toBe(true)
    expect(pixel(raster, 23, 10)[2]).toBeGreaterThan(80)
    expect(pixel(raster, 23, 10)[3]).toBeGreaterThan(80)
  })

  it('smudges nothing where nothing is painted', async () => {
    expect(
      await renderPainting(chain([smear(1, LINE)]), { x: 1, y: 1 }),
    ).toBeUndefined()
  })

  it('gives the same picture with smudges from a checkpoint as from replaying every stroke', async () => {
    const strokes = chain(
      Array.from({ length: CHECKPOINT_EVERY + 4 }, (_, index) =>
        index % 3 === 2
          ? smear(index, [
              [index * 3, 0, 1],
              [index * 3 + 10, 40, 0.7],
            ])
          : paint(
              index,
              [
                [0, index * 3, 1],
                [70, index * 3 + 4, 1],
              ],
              { colour: index % 2 === 0 ? '#22aa44' : '#aa2244' },
            ),
      ),
    )
    const checkpoints = new MemoryCheckpoints()

    const replayed = await renderPainting(strokes, { x: 1.5, y: 1.5 })
    await renderPainting(
      strokes.slice(0, CHECKPOINT_EVERY),
      { x: 1.5, y: 1.5 },
      { checkpoints },
    )
    const resumed = await renderPainting(
      strokes,
      { x: 1.5, y: 1.5 },
      { checkpoints },
    )

    expect(checkpoints.saved.size).toBe(1)
    expect(resumed?.left).toBe(replayed?.left)
    expect(resumed?.top).toBe(replayed?.top)
    expect(
      resumed?.image.data.equals(replayed?.image.data ?? Buffer.alloc(0)),
    ).toBe(true)
  })

  it('clones what is painted so far, in the order the strokes were made', async () => {
    const raster = await renderPainting(
      chain([
        paint(1, LINE),
        sample(
          2,
          'clone',
          [
            [35, 40, 1],
            [40, 40, 1],
          ],
          [0, -20],
        ),
      ]),
      { x: 1, y: 1 },
    )

    expect(pixel(raster, 37, 40)).toEqual([255, 0, 0, 255])
    expect(pixel(raster, 37, 30)).toEqual([0, 0, 0, 0])
  })

  it.each(['clone', 'heal'] as const)(
    '%s copies the base past its edge and leaves the base as it was: a clone keeps the colour, a heal takes the transparency round it',
    async (tool) => {
      const base = solidRaster(40, 40, [0, 0, 255, 255], 0, 0)
      const before = Buffer.from(base.image.data)

      const raster = await renderPainting(
        chain([
          sample(
            1,
            tool,
            [
              [50, 20, 1],
              [52, 20, 1],
            ],
            [-40, 0],
          ),
        ]),
        { x: 1, y: 1 },
        { base },
      )

      const [, , blue = 0, alpha = 0] = pixel(raster, 51, 20)
      if (tool === 'clone') {
        expect(blue).toBeGreaterThan(200)
        expect(alpha).toBeGreaterThan(200)
      } else {
        expect(raster?.left).toBeLessThanOrEqual(47)
        expect(alpha).toBeLessThan(40)
      }
      expect(base.image.data.equals(before)).toBe(true)
    },
  )

  it('copies nothing where nothing is painted', async () => {
    expect(
      await renderPainting(chain([sample(1, 'clone', LINE, [5, 5])]), {
        x: 1,
        y: 1,
      }),
    ).toBeUndefined()
  })

  it('is undefined when nothing is painted', async () => {
    expect(await renderPainting([], { x: 1, y: 1 })).toBeUndefined()
    expect(
      await renderPainting(chain([eraser(1, LINE)]), { x: 1, y: 1 }),
    ).toBeUndefined()
  })
})

describe('renderPainting with gradients and bucket fills (painting decisions 34 and 40)', () => {
  it('blends a linear gradient across its clip, faded by its opacity', async () => {
    const gradient: Stroke = {
      id: '00000000-0000-4000-8000-000000000101',
      tool: 'gradient',
      type: 'linear',
      from: [0, 0],
      to: [100, 0],
      stops: [
        { colour: '#000000', at: 0 },
        { colour: '#ffffff', at: 100 },
      ],
      opacity: 100,
      clip: [
        [0, 0],
        [100, 0],
        [100, 10],
        [0, 10],
      ],
    }
    const raster = await renderPainting(chain([gradient]), { x: 1, y: 1 })

    expect(pixel(raster, 0, 5)).toEqual([1, 1, 1, 255])
    expect(pixel(raster, 49, 5)).toEqual([126, 126, 126, 255])
    expect(pixel(raster, 99, 5)).toEqual([254, 254, 254, 255])
    expect(raster?.image.width).toBe(100)
    expect(raster?.image.height).toBe(10)
  })

  it('fills only the saved area of a bucket fill, at half size by how much it covers', async () => {
    const bucket: Stroke = {
      id: '00000000-0000-4000-8000-000000000102',
      tool: 'bucket',
      colour: '#ff0000',
      opacity: 100,
      at: [2, 2],
      tolerance: 0,
      contiguous: true,
      area: {
        top: 2,
        rows: [
          [2, 6],
          [2, 6],
          [2, 4],
          [2, 4],
        ],
      },
      clip: WIDE,
    }
    const full = await renderPainting(chain([bucket]), { x: 1, y: 1 })

    expect(pixel(full, 3, 3)).toEqual([255, 0, 0, 255])
    expect(pixel(full, 5, 5)).toEqual([0, 0, 0, 0])

    const half = await renderPainting(chain([bucket]), { x: 0.5, y: 0.5 })
    expect(pixel(half, 1, 1)).toEqual([255, 0, 0, 255])
    expect(pixel(half, 2, 2)).toEqual([0, 0, 0, 0])
  })
})

const RIGHT_HALF: Selection = {
  steps: [
    {
      op: 'shape',
      mode: 'add',
      strength: 100,
      shape: { kind: 'rectangle', from: [40, 0], to: [100, 100] },
    },
  ],
}

describe('renderPainting under a selection (painting decision 41)', () => {
  it('paints only inside the selection the stroke was made under', async () => {
    const raster = await renderPainting(
      chain([paint(1, LINE, { selection: RIGHT_HALF })]),
      { x: 1, y: 1 },
    )

    expect(pixel(raster, 50, 20)).toEqual([255, 0, 0, 255])
    expect(pixel(raster, 30, 20)).toEqual([0, 0, 0, 0])
  })

  it('erases, fills and smudges only inside it, and leaves the base as it was', async () => {
    const base = solidRaster(100, 40, [0, 0, 255, 255], 0, 0)
    const before = Buffer.from(base.image.data)
    const raster = await renderPainting(
      chain([
        { ...eraser(1, LINE), selection: RIGHT_HALF },
        {
          ...fillOf(2, [
            [0, 30],
            [100, 30],
            [100, 40],
            [0, 40],
          ]),
          selection: RIGHT_HALF,
        },
        {
          ...smear(3, [
            [30, 5, 1],
            [60, 5, 1],
          ]),
          selection: RIGHT_HALF,
        },
      ]),
      { x: 1, y: 1 },
      { base },
    )

    expect(pixel(raster, 50, 20)[3]).toBe(0)
    expect(pixel(raster, 30, 20)).toEqual([0, 0, 255, 255])
    expect(pixel(raster, 50, 35)).toEqual([0, 255, 0, 255])
    expect(pixel(raster, 30, 35)).toEqual([0, 0, 255, 255])
    expect(base.image.data.equals(before)).toBe(true)
  })

  it('blends the stroke in by how much a feathered selection covers', async () => {
    const raster = await renderPainting(
      chain([
        paint(1, LINE, {
          selection: {
            steps: [...RIGHT_HALF.steps, { op: 'feather', radius: 6 }],
          },
        }),
      ]),
      { x: 1, y: 1 },
    )

    const edge = pixel(raster, 40, 20)[3] ?? 0
    expect(edge).toBeGreaterThan(60)
    expect(edge).toBeLessThan(200)
    expect(pixel(raster, 55, 20)).toEqual([255, 0, 0, 255])
  })
})

describe('renderPainting with a clear stroke (painting decision 41)', () => {
  it('takes the layer away inside the selection only, and grows nothing', async () => {
    const base = solidRaster(100, 40, [0, 0, 255, 255], 0, 0)
    const clear: Stroke = {
      id: '00000000-0000-4000-8000-000000000009',
      tool: 'clear',
      clip: WIDE,
      selection: RIGHT_HALF,
    }

    const raster = await renderPainting(
      chain([clear]),
      { x: 1, y: 1 },
      { base },
    )

    expect(pixel(raster, 50, 20)[3]).toBe(0)
    expect(pixel(raster, 30, 20)).toEqual([0, 0, 255, 255])
    expect(raster?.image.width).toBe(100)
    expect(await renderPainting(chain([clear]), { x: 1, y: 1 })).toBeUndefined()
  })
})

describe('renderPainting with a clear stroke that applies a mask (masks decision 15)', () => {
  const LEFT_HALF = {
    density: 100,
    steps: [
      {
        op: 'shape' as const,
        mode: 'add' as const,
        strength: 100,
        shape: {
          kind: 'rectangle' as const,
          from: [0, 0] as [number, number],
          to: [50, 40] as [number, number],
        },
      },
    ],
  }

  function applied(mask: Extract<Stroke, { tool: 'clear' }>['mask']): Stroke {
    return {
      id: '00000000-0000-4000-8000-000000000031',
      tool: 'clear',
      clip: WIDE,
      ...(mask === undefined ? {} : { mask }),
    }
  }

  it('clears the layer where its mask hid it, keeps it where shown, and grows nothing', async () => {
    const base = solidRaster(100, 40, [0, 0, 255, 255], 0, 0)

    const raster = await renderPainting(
      chain([applied({ mask: LEFT_HALF, canvas: { width: 100, height: 40 } })]),
      { x: 1, y: 1 },
      { base },
    )

    expect(pixel(raster, 30, 20)).toEqual([0, 0, 255, 255])
    expect(pixel(raster, 70, 20)[3]).toBe(0)
    expect(raster?.image.width).toBe(100)
  })

  it('clears partly where the mask was grey, and where a mask pinned to the canvas lay over the layer', async () => {
    const base = solidRaster(100, 40, [0, 0, 255, 255], 0, 0)
    const grey = applied({
      mask: { ...LEFT_HALF, density: 50 },
      canvas: { width: 100, height: 40 },
    })
    const pinned = applied({
      mask: LEFT_HALF,
      canvas: { width: 100, height: 40 },
      over: [
        [-20, 0],
        [80, 0],
        [80, 40],
        [-20, 40],
      ],
    })

    const greyed = await renderPainting(chain([grey]), { x: 1, y: 1 }, { base })
    const moved = await renderPainting(
      chain([pinned]),
      { x: 1, y: 1 },
      { base },
    )

    expect(Math.abs((pixel(greyed, 70, 20)[3] ?? 0) - 128)).toBeLessThanOrEqual(
      1,
    )
    expect(pixel(moved, 20, 20)[3]).toBe(255)
    expect(pixel(moved, 40, 20)[3]).toBe(0)
  })

  it('reads the library images of its mask from the files the plan gave it', async () => {
    const { mkdtemp, rm } = await import('node:fs/promises')
    const { tmpdir } = await import('node:os')
    const path = await import('node:path')
    const sharp = (await import('sharp')).default
    const directory = await mkdtemp(
      path.join(tmpdir(), 'lemonify-applied-mask-'),
    )
    try {
      const file = path.join(directory, 'half.png')
      await sharp({
        create: {
          width: 100,
          height: 40,
          channels: 4,
          background: { r: 0, g: 0, b: 0, alpha: 0 },
        },
      })
        .composite([
          {
            input: {
              create: {
                width: 50,
                height: 40,
                channels: 4,
                background: '#ffffff',
              },
            },
            left: 0,
            top: 0,
          },
        ])
        .png()
        .toFile(file)
      const sourceId = '2b0c1d64-6f5e-4c0f-9a51-6d1b3c9e7a10'
      const stroke = applied({
        mask: {
          density: 100,
          steps: [
            {
              op: 'image',
              mode: 'add',
              strength: 100,
              image: {
                sourceId,
                channel: 'alpha',
                fit: 'stretch',
                anchor: 'centre',
                x: 0,
                y: 0,
                scale: 100,
                rotation: 0,
              },
            },
          ],
        },
        canvas: { width: 100, height: 40 },
      })
      const base = solidRaster(100, 40, [0, 0, 255, 255], 0, 0)
      const [painted] = chain([stroke])
      if (painted === undefined) throw new Error('No stroke.')

      const raster = await renderPainting(
        [{ ...painted, maskImages: { [sourceId]: file } }],
        { x: 1, y: 1 },
        { base },
      )

      expect(pixel(raster, 30, 20)[3]).toBe(255)
      expect(pixel(raster, 70, 20)[3]).toBe(0)
      await expect(
        renderPainting([painted], { x: 1, y: 1 }, { base }),
      ).rejects.toThrow(/no longer available/)
    } finally {
      await rm(directory, { recursive: true, force: true })
    }
  })
})

describe('renderPainting under a mask loaded as a selection (masks decision 16)', () => {
  const FULL: Extract<Stroke, { tool: 'fill' }>['outline'] = [
    [0, 0],
    [100, 0],
    [100, 40],
    [0, 40],
  ]

  it("fills only where the loaded mask's painting shows", async () => {
    const maskStroke = {
      ...fillOf(20, [
        [60, 0],
        [100, 0],
        [100, 40],
        [60, 40],
      ]),
      colour: '#ffffff',
    }
    const fill = {
      ...fillOf(21, FULL),
      selection: {
        steps: [
          {
            op: 'shape' as const,
            mode: 'add' as const,
            strength: 100,
            shape: {
              kind: 'mask' as const,
              mask: {
                mask: {
                  density: 100,
                  painting: { head: maskStroke.id, count: 1 },
                  steps: [{ op: 'painting' as const }],
                },
                painting: [maskStroke],
                canvas: { width: 100, height: 40 },
              },
            },
          },
        ],
      },
    }

    const raster = await renderPainting(chain([fill]), { x: 1, y: 1 })

    expect(pixel(raster, 80, 20)).toEqual([0, 255, 0, 255])
    expect(pixel(raster, 30, 20)[3]).toBe(0)
  })

  it('reads the library images of the loaded mask from the files the plan gave the stroke', async () => {
    const { mkdtemp, rm } = await import('node:fs/promises')
    const { tmpdir } = await import('node:os')
    const path = await import('node:path')
    const sharp = (await import('sharp')).default
    const directory = await mkdtemp(
      path.join(tmpdir(), 'lemonify-loaded-mask-'),
    )
    try {
      const file = path.join(directory, 'left.png')
      await sharp({
        create: {
          width: 100,
          height: 40,
          channels: 4,
          background: { r: 0, g: 0, b: 0, alpha: 0 },
        },
      })
        .composite([
          {
            input: {
              create: {
                width: 50,
                height: 40,
                channels: 4,
                background: '#ffffff',
              },
            },
            left: 0,
            top: 0,
          },
        ])
        .png()
        .toFile(file)
      const sourceId = '2b0c1d64-6f5e-4c0f-9a51-6d1b3c9e7a61'
      const fill: Stroke = {
        ...fillOf(22, FULL),
        selection: {
          steps: [
            {
              op: 'shape',
              mode: 'add',
              strength: 100,
              shape: {
                kind: 'mask',
                mask: {
                  mask: {
                    density: 100,
                    steps: [
                      {
                        op: 'image',
                        mode: 'add',
                        strength: 100,
                        image: {
                          sourceId,
                          channel: 'alpha',
                          fit: 'stretch',
                          anchor: 'centre',
                          x: 0,
                          y: 0,
                          scale: 100,
                          rotation: 0,
                        },
                      },
                    ],
                  },
                  canvas: { width: 100, height: 40 },
                },
              },
            },
          ],
        },
      }
      const [painted] = chain([fill])
      if (painted === undefined) throw new Error('No stroke.')

      const raster = await renderPainting(
        [{ ...painted, maskImages: { [sourceId]: file } }],
        { x: 1, y: 1 },
      )

      expect(pixel(raster, 30, 20)).toEqual([0, 255, 0, 255])
      expect(pixel(raster, 70, 20)[3]).toBe(0)
      await expect(renderPainting([painted], { x: 1, y: 1 })).rejects.toThrow(
        /no longer available/,
      )
    } finally {
      await rm(directory, { recursive: true, force: true })
    }
  })
})
