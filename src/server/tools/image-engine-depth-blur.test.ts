import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import path from 'node:path'

import sharp from 'sharp'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'

import { EngineTargetKind, SharpImageEngine } from './image-engine.ts'

const engine = new SharpImageEngine()
const WIDTH = 64
const HEIGHT = 32
let directory: string

beforeEach(async () => {
  directory = await mkdtemp(path.join(tmpdir(), 'lemonify-depth-blur-'))
})

afterEach(async () => {
  await rm(directory, { recursive: true, force: true })
})

/** Columns of black and white, one pixel wide: any blur greys them. */
async function stripes(file: string): Promise<void> {
  const data = Buffer.alloc(WIDTH * HEIGHT * 4)
  for (let y = 0; y < HEIGHT; y += 1) {
    for (let x = 0; x < WIDTH; x += 1) {
      const at = (y * WIDTH + x) * 4
      const grey = x % 2 === 0 ? 0 : 255
      data.fill(grey, at, at + 3)
      data[at + 3] = 255
    }
  }
  await sharp(data, { raw: { width: WIDTH, height: HEIGHT, channels: 4 } })
    .png()
    .toFile(file)
}

/** A depth two pixels wide, near on the left and far on the right, which the engine stretches over the picture. */
async function nearLeft(file: string): Promise<void> {
  await sharp(Buffer.from([255, 0]), {
    raw: { width: 2, height: 1, channels: 1 },
  })
    .png()
    .toFile(file)
}

async function render(strength: number): Promise<Buffer> {
  const input = path.join(directory, 'in.png')
  const depth = path.join(directory, 'depth.png')
  await stripes(input)
  await nearLeft(depth)
  const output = path.join(directory, `out-${strength}.png`)
  await engine.render({
    input: { kind: 'file', path: input },
    steps: [
      {
        kind: 'depth-blur',
        depth,
        settings: { focus: 1, strength, depthOfField: 0.2 },
      },
    ],
    target: { kind: EngineTargetKind.Intermediate },
    output,
  })
  return sharp(output).ensureAlpha().raw().toBuffer()
}

function contrastAt(pixels: Buffer, x: number): number {
  const y = HEIGHT / 2
  const a = pixels[(y * WIDTH + x) * 4] ?? 0
  const b = pixels[(y * WIDTH + x + 1) * 4] ?? 0
  return Math.abs(a - b)
}

describe('the depth blur Portrait focus draws (AI tools decision 26)', () => {
  it('keeps what is in focus sharp and blurs what is far from it', async () => {
    const pixels = await render(100)
    expect(contrastAt(pixels, 4)).toBe(255)
    expect(contrastAt(pixels, WIDTH - 6)).toBeLessThan(40)
  })

  it('changes nothing at no strength', async () => {
    const pixels = await render(0)
    expect(contrastAt(pixels, WIDTH - 6)).toBe(255)
  })
})
