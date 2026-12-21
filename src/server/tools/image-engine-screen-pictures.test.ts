import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import path from 'node:path'

import sharp from 'sharp'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'

import { EngineTargetKind, SharpImageEngine } from './image-engine.ts'

const engine = new SharpImageEngine()
const WIDTH = 40
const HEIGHT = 30
const CHANNELS = 4

let directory: string

beforeEach(async () => {
  directory = await mkdtemp(path.join(tmpdir(), 'lemonify-screen-pictures-'))
})

afterEach(async () => {
  await rm(directory, { recursive: true, force: true })
})

/**
 * Pixels that differ from each other, so a lossy encoding would show, with
 * every alpha from see-through to solid, and fully transparent pixels that
 * keep a colour of their own.
 */
function noise(): Buffer {
  const data = Buffer.alloc(WIDTH * HEIGHT * CHANNELS)
  for (let index = 0; index < data.length; index += 1) {
    data[index] = (index * 97 + (index >> 3) * 31) % 256
  }
  for (let pixel = 0; pixel < WIDTH * HEIGHT; pixel += 7) {
    data[pixel * CHANNELS + 3] = 0
  }
  return data
}

describe('the pictures the server makes for the screen (decision 23 of the browser preview to-do)', () => {
  for (const kind of [
    EngineTargetKind.Preview,
    EngineTargetKind.Thumbnail,
    EngineTargetKind.WorkflowNode,
  ] as const) {
    it(`writes the ${kind} as a lossless WebP with exactly the pixels it drew`, async () => {
      const pixels = noise()
      const input = path.join(directory, 'noise.png')
      await sharp(pixels, {
        raw: { width: WIDTH, height: HEIGHT, channels: CHANNELS },
      })
        .png()
        .toFile(input)
      const output = path.join(directory, `${kind}.webp`)

      const info = await engine.render({
        input: { kind: 'file', path: input },
        steps: [],
        target: { kind },
        output,
      })

      expect(info).toMatchObject({
        format: 'webp',
        width: WIDTH,
        height: HEIGHT,
      })
      const { data, info: decoded } = await sharp(output)
        .raw()
        .toBuffer({ resolveWithObject: true })
      expect(decoded.channels).toBe(CHANNELS)
      expect(data.equals(pixels)).toBe(true)
    })
  }
})
