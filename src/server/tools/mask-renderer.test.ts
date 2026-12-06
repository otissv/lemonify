// @vitest-environment node
import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import path from 'node:path'

import sharp from 'sharp'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'

import type { Mask } from '@/features/masks/mask'
import { MaskInputError, maskCoverage } from '@/features/masks/mask-coverage'
import type { Stroke } from '@/features/painting/stroke'

import { renderMask } from './mask-renderer.ts'

const SOURCE = '2b0c1d64-6f5e-4c0f-9a51-6d1b3c9e7a10'
const HEAD = '00000000-0000-4000-8000-000000000001'
const SPACE = { width: 20, height: 10 }
const ONE = { x: 1, y: 1 }
const BOX = { left: 0, top: 0, right: 20, bottom: 10 }

let root: string
let imageFile: string

beforeEach(async () => {
  root = await mkdtemp(path.join(tmpdir(), 'mask-'))
  imageFile = path.join(root, 'halves.png')
  await sharp({
    create: { width: 4, height: 2, channels: 4, background: '#000000' },
  })
    .composite([
      {
        input: {
          create: { width: 2, height: 2, channels: 4, background: '#ffffff' },
        },
        left: 0,
        top: 0,
      },
    ])
    .png()
    .toFile(imageFile)
})

afterEach(async () => {
  await rm(root, { recursive: true, force: true })
})

const GREY_LINE: Stroke = {
  id: HEAD,
  tool: 'paint',
  colour: '#808080',
  brush: { size: 4, hardness: 100, opacity: 100, flow: 100, spacing: 10 },
  points: [
    [2, 5, 1],
    [18, 5, 1],
  ],
  clip: [
    [0, 0],
    [20, 0],
    [20, 10],
    [0, 10],
  ],
}

const MASK: Mask = {
  density: 100,
  painting: { head: HEAD, count: 1 },
  steps: [
    {
      op: 'image',
      mode: 'add',
      strength: 100,
      image: {
        sourceId: SOURCE,
        channel: 'brightness',
        fit: 'stretch',
        anchor: 'centre',
        x: 0,
        y: 0,
        scale: 100,
        rotation: 0,
      },
    },
    { op: 'painting' },
  ],
}

describe('the server draws a mask (masks decision 9)', () => {
  it('reads its library images and draws its painting, giving what the shared code gives for them', async () => {
    const coverage = await renderMask(MASK, SPACE, ONE, BOX, {
      imagePath: async (id) => (id === SOURCE ? imageFile : undefined),
      painting: [{ stroke: GREY_LINE, digest: 'd1' }],
    })

    expect(coverage).toHaveLength(200)
    expect(coverage[0]).toBe(255)
    expect(coverage[19]).toBe(0)
    expect(coverage[5 * 20 + 15]).toBe(128)
    expect(coverage[5 * 20 + 4]).toBe(128)
    const decoded = await sharp(imageFile)
      .ensureAlpha()
      .raw()
      .toBuffer({ resolveWithObject: true })
    const withoutPainting = await renderMask(
      {
        ...MASK,
        painting: undefined,
        steps: [MASK.steps[0] ?? { op: 'invert' }],
      },
      SPACE,
      ONE,
      BOX,
      {
        imagePath: async () => imageFile,
      },
    )
    expect(withoutPainting).toEqual(
      maskCoverage(
        { density: 100, steps: [MASK.steps[0] ?? { op: 'invert' }] },
        SPACE,
        {
          images: new Map([
            [
              SOURCE,
              {
                width: decoded.info.width,
                height: decoded.info.height,
                data: decoded.data,
              },
            ],
          ]),
        },
        ONE,
        BOX,
      ),
    )
  })

  it('draws the same picture whoever asks, the preview, the export, a workflow run or the CLI', async () => {
    const options = {
      imagePath: async () => imageFile,
      painting: [{ stroke: GREY_LINE, digest: 'd1' }],
    }

    expect(await renderMask(MASK, SPACE, ONE, BOX, options)).toEqual(
      await renderMask(MASK, SPACE, ONE, BOX, options),
    )
  })

  it('refuses a mask whose image is gone, or whose painting was not given', async () => {
    await expect(
      renderMask(MASK, SPACE, ONE, BOX, {
        imagePath: async () => undefined,
        painting: [],
      }),
    ).rejects.toThrow(MaskInputError)
    await expect(
      renderMask(MASK, SPACE, ONE, BOX, { imagePath: async () => imageFile }),
    ).rejects.toThrow(MaskInputError)
  })
})
