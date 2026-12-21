import sharp from 'sharp'
import { describe, expect, it } from 'vitest'

import {
  gravityOf,
  resizeLayout,
} from '@/features/render-engine/versions/sharp/resize-layout'
import type { SharpOpOf } from '@/features/render-engine/versions/sharp/sharp-step-version'

type ResizeOp = SharpOpOf<'resize'>

const WIDTH = 100
const HEIGHT = 50

/** A picture whose red is the column and green the row, so where a crop or embed puts it can be read back. */
function gradient(): Buffer {
  const data = Buffer.alloc(WIDTH * HEIGHT * 4)
  for (let y = 0; y < HEIGHT; y += 1) {
    for (let x = 0; x < WIDTH; x += 1) {
      data.set([x, y, 0, 255], (y * WIDTH + x) * 4)
    }
  }
  return data
}

async function sharpResize(
  op: ResizeOp,
): Promise<{ width: number; height: number; data: Buffer }> {
  const { op: _op, ...options } = op
  const { data, info } = await sharp(gradient(), {
    raw: { width: WIDTH, height: HEIGHT, channels: 4 },
  })
    .resize(options)
    .raw()
    .toBuffer({ resolveWithObject: true })
  return { width: info.width, height: info.height, data }
}

const SIZES: ReadonlyArray<ResizeOp> = [
  { op: 'resize', width: 40 },
  { op: 'resize', height: 30 },
  { op: 'resize', width: 33, height: 33 },
  { op: 'resize', width: 33, height: 33, fit: 'contain' },
  { op: 'resize', width: 33, height: 33, fit: 'fill' },
  { op: 'resize', width: 33, height: 33, fit: 'inside' },
  { op: 'resize', width: 33, height: 33, fit: 'outside' },
  { op: 'resize', width: 333, height: 70, fit: 'inside' },
  { op: 'resize', width: 300, withoutEnlargement: true },
  { op: 'resize', width: 30, withoutReduction: true },
  {
    op: 'resize',
    width: 160,
    height: 40,
    withoutEnlargement: true,
    fit: 'contain',
  },
  { op: 'resize', width: 37, height: 61, fit: 'cover' },
  { op: 'resize', width: 3 },
  { op: 'resize' },
]

describe('a resize laid out as Sharp lays it out (section 6 of the browser preview to-do)', () => {
  it.each(SIZES)('has the size Sharp gives %o', async (op) => {
    const layout = resizeLayout({ width: WIDTH, height: HEIGHT }, op)
    const made = await sharpResize(op)
    expect(layout?.output).toEqual({ width: made.width, height: made.height })
  })

  it.each([
    'centre',
    'north',
    'south',
    'east',
    'west',
    'northeast',
    'southwest',
    'top',
    'left bottom',
    4,
  ] as const)('crops where Sharp crops for position %s', async (position) => {
    const op: ResizeOp = {
      op: 'resize',
      width: 41,
      height: HEIGHT,
      fit: 'cover',
      position,
    }
    const layout = resizeLayout({ width: WIDTH, height: HEIGHT }, op)
    const made = await sharpResize(op)
    expect(layout?.resized).toBeUndefined()
    expect(0 - (layout?.at.left ?? 0)).toBe(made.data[0])
  })

  it.each(['centre', 'north', 'southeast', 'right top', 7] as const)(
    'embeds where Sharp embeds for position %s',
    async (position) => {
      const op: ResizeOp = {
        op: 'resize',
        width: 140,
        height: HEIGHT,
        fit: 'contain',
        position,
        background: '#ff000080',
      }
      const layout = resizeLayout({ width: WIDTH, height: HEIGHT }, op)
      const made = await sharpResize(op)
      if (layout === undefined) throw new Error('No layout.')
      expect(layout.resized).toBeUndefined()
      let first = 0
      while (made.data[first * 4 + 3] !== 255) first += 1
      expect(first).toBe(layout.at.top * 140 + layout.at.left)
      expect([...made.data.subarray(0, 4)]).toEqual(
        layout.at.left > 0 || layout.at.top > 0
          ? [255, 0, 0, 128]
          : [0, 0, 0, 255],
      )
    },
  )

  it('reads Sharp’s gravities, positions and their numbers', () => {
    expect(gravityOf(undefined)).toBe(0)
    expect(gravityOf('center')).toBe(0)
    expect(gravityOf('northwest')).toBe(8)
    expect(gravityOf('left top')).toBe(8)
    expect(gravityOf(5)).toBe(5)
  })

  it('turns down a kernel other than lanczos3, and positions chosen by what the picture holds (decision 31)', () => {
    expect(
      resizeLayout(
        { width: WIDTH, height: HEIGHT },
        { op: 'resize', width: 40, kernel: 'nearest' },
      ),
    ).toBeUndefined()
    expect(
      resizeLayout(
        { width: WIDTH, height: HEIGHT },
        { op: 'resize', width: 40, height: 40, position: 'entropy' },
      ),
    ).toBeUndefined()
    expect(
      resizeLayout(
        { width: WIDTH, height: HEIGHT },
        { op: 'resize', width: 40, height: 40, position: 17 },
      ),
    ).toBeUndefined()
    expect(
      resizeLayout(
        { width: WIDTH, height: HEIGHT },
        {
          op: 'resize',
          width: 40,
          height: 40,
          fit: 'contain',
          background: 'hsl(1, 2%, 3%)',
        },
      ),
    ).toBeUndefined()
    expect(
      resizeLayout(
        { width: WIDTH, height: HEIGHT },
        { op: 'resize', width: 40, kernel: 'lanczos3' },
      ),
    ).toBeDefined()
  })
})

describe('a contain that cannot shrink to the box asked for', () => {
  it('places the picture by the size asked for, past the left edge, as Sharp does', () => {
    const layout = resizeLayout(
      { width: 320, height: 240 },
      {
        op: 'resize',
        width: 100,
        height: 500,
        fit: 'contain',
        withoutReduction: true,
      },
    )
    expect(layout).toMatchObject({
      output: { width: 320, height: 500 },
      at: { left: -110, top: 130 },
    })
  })
})
