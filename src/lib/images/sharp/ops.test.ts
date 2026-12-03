// @vitest-environment node
import { describe, expect, it } from 'vitest'
import { z } from 'zod'

import sharp from 'sharp'

import { formatForFile } from './formats.ts'
import {
  SHARP_OP_NAMES,
  applySharpOps,
  isSharpOpName,
  opsFormat,
  sharpOpSchema,
} from './ops.ts'
import type { SharpOp } from './ops.ts'

describe('sharpOpSchema', () => {
  it.each([
    { op: 'resize', width: 300, fit: 'cover', position: 'attention' },
    { op: 'rotate', angle: 90, background: '#ffffff' },
    { op: 'extract', left: 0, top: 0, width: 10, height: 10 },
    { op: 'affine', matrix: [1, 0.2, 0, 1], interpolator: 'nohalo' },
    { op: 'blur', sigma: 2 },
    { op: 'modulate', brightness: 1.2, hue: 90 },
    {
      op: 'convolve',
      width: 3,
      height: 3,
      kernel: [0, 0, 0, 0, 1, 0, 0, 0, 0],
    },
    {
      op: 'recomb',
      matrix: [
        [1, 0, 0],
        [0, 1, 0],
        [0, 0, 1],
      ],
    },
    { op: 'tint', colour: { r: 255, g: 0, b: 0 } },
    { op: 'grayscale' },
    { op: 'extractChannel', channel: 'green' },
    {
      op: 'composite',
      images: [{ input: 'logo.png', gravity: 'southeast', blend: 'over' }],
    },
    { op: 'withMetadata', orientation: 1 },
    { op: 'webp', quality: 80, lossless: false, loop: 0 },
    { op: 'toFormat', format: 'jpeg', options: { quality: 70 } },
    { op: 'tile', size: 512, layout: 'dz' },
    { op: 'timeout', seconds: 10 },
  ])('accepts $op', (op) => {
    expect(sharpOpSchema.safeParse(op).success).toBe(true)
  })

  it.each<[unknown, string]>([
    [{ op: 'explode' }, 'unknown op'],
    [{ op: 'resize', fit: 'squash' }, 'unknown enum value'],
    [{ op: 'resize', widht: 300 }, 'misspelled key'],
    [{ op: 'webp', quality: 101 }, 'out-of-range quality'],
    [{ op: 'extract', left: 0, top: 0, width: 10 }, 'missing height'],
    [{ op: 'convolve', width: 3, height: 3, kernel: [1, 2] }, 'short kernel'],
    [{ op: 'sharpen', m1: 1 }, 'sharpen options without sigma'],
    [
      { op: 'toFormat', format: 'png', options: { lossless: true } },
      'options of another format',
    ],
  ])('rejects %j (%s)', (op) => {
    expect(sharpOpSchema.safeParse(op).success).toBe(false)
  })

  it('exports a JSON Schema that lists every op', () => {
    const schema = JSON.stringify(
      z.toJSONSchema(sharpOpSchema, { io: 'input', unrepresentable: 'any' }),
    )
    for (const name of SHARP_OP_NAMES) expect(schema).toContain(`"${name}"`)
  })

  it('covers every chainable Sharp operation, and the scale and opacity of the picture', () => {
    expect([...SHARP_OP_NAMES].sort()).toEqual(
      [
        'opacity',
        'scale',
        'affine',
        'autoOrient',
        'avif',
        'bandbool',
        'blur',
        'boolean',
        'clahe',
        'composite',
        'convolve',
        'dilate',
        'ensureAlpha',
        'erode',
        'extend',
        'extract',
        'extractChannel',
        'flatten',
        'flip',
        'flop',
        'gamma',
        'gif',
        'grayscale',
        'greyscale',
        'heif',
        'joinChannel',
        'jp2',
        'jpeg',
        'jxl',
        'keepExif',
        'keepIccProfile',
        'keepMetadata',
        'keepXmp',
        'linear',
        'median',
        'modulate',
        'negate',
        'normalise',
        'normalize',
        'pipelineColorspace',
        'pipelineColourspace',
        'png',
        'raw',
        'recomb',
        'removeAlpha',
        'resize',
        'rotate',
        'sharpen',
        'threshold',
        'tiff',
        'tile',
        'timeout',
        'tint',
        'toColorspace',
        'toColourspace',
        'toFormat',
        'trim',
        'unflatten',
        'webp',
        'withDensity',
        'withExif',
        'withExifMerge',
        'withIccProfile',
        'withMetadata',
        'withXmp',
      ].sort(),
    )
  })
})

describe('negate', () => {
  it.each<[SharpOp]>([[{ op: 'negate' }], [{ op: 'negate', alpha: false }]])(
    'inverts the colours of %j',
    async (op) => {
      const image = sharp({
        create: { width: 2, height: 2, channels: 3, background: '#ff0000' },
      })
      const { data } = await applySharpOps(image, [op])
        .raw()
        .toBuffer({ resolveWithObject: true })
      expect([...data.subarray(0, 3)]).toEqual([0, 255, 255])
    },
  )
})

describe('negate and transparency', () => {
  it('keeps the transparency of the picture unless asked to invert it', async () => {
    const make = () =>
      sharp({
        create: {
          width: 2,
          height: 2,
          channels: 4,
          background: { r: 255, g: 0, b: 0, alpha: 1 },
        },
      })
    const alphaOf = async (op: SharpOp): Promise<number> => {
      const { data } = await applySharpOps(make(), [op])
        .raw()
        .toBuffer({ resolveWithObject: true })
      return data[3] ?? -1
    }
    expect(await alphaOf({ op: 'negate' })).toBe(255)
    expect(await alphaOf({ op: 'negate', alpha: true })).toBe(0)
  })
})

describe('opsFormat', () => {
  it.each<[SharpOp[], string | undefined]>([
    [[], undefined],
    [[{ op: 'flip' }, { op: 'tile' }], undefined],
    [[{ op: 'png' }, { op: 'webp', quality: 60 }], 'webp'],
    [[{ op: 'toFormat', format: 'avif' }, { op: 'keepExif' }], 'avif'],
  ])('reads %j as %s', (ops, format) => {
    expect(opsFormat(ops)).toBe(format)
  })
})

describe('applySharpOps stages', () => {
  const ops: SharpOp[] = [{ op: 'resize', width: 4 }, { op: 'png' }]

  it('applies only pixel ops in the pixels stage', async () => {
    const image = sharp({
      create: { width: 8, height: 8, channels: 3, background: '#000' },
    }).jpeg()
    const { info } = await applySharpOps(image, ops, 'pixels').toBuffer({
      resolveWithObject: true,
    })
    expect(info).toMatchObject({ width: 4, format: 'jpeg' })
  })

  it('applies only output ops in the output stage', async () => {
    const image = sharp({
      create: { width: 8, height: 8, channels: 3, background: '#000' },
    })
    const { info } = await applySharpOps(image, ops, 'output').toBuffer({
      resolveWithObject: true,
    })
    expect(info).toMatchObject({ width: 8, format: 'png' })
  })
})

describe('formatForFile', () => {
  it.each([
    ['a.JPG', 'jpeg'],
    ['a.jpeg', 'jpeg'],
    ['a.tif', 'tiff'],
    ['a.avif', 'avif'],
    ['a.svg', undefined],
  ])('maps %s to %s', (file, format) => {
    expect(formatForFile(file)).toBe(format)
  })
})

describe('isSharpOpName', () => {
  it('knows every Sharp operation by its name, and nothing else', () => {
    for (const name of SHARP_OP_NAMES) expect(isSharpOpName(name)).toBe(true)
    expect(isSharpOpName('sharpen')).toBe(true)
    expect(isSharpOpName('toString')).toBe(false)
    expect(isSharpOpName('constructor')).toBe(false)
    expect(isSharpOpName('emboss')).toBe(false)
  })
})
