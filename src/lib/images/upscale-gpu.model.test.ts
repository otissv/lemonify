// @vitest-environment node
import { spawnSync } from 'node:child_process'
import { mkdir, mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import path from 'node:path'
import sharp from 'sharp'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'

import { upscaleImages } from './upscale.ts'
import { MODELS_ROOT } from './upscale-models.ts'
import { parseUpscaleOptions, resolveModel } from './upscale-options.ts'
import { createUpscaylEngine } from './upscayl-engine.ts'

/** The smallest upscale model in the catalogue (about 1.2 MB), so the test is as light on the GPU as a real upscale can be. */
const LIGHTEST_UPSCALE_MODEL = '4xLSDIRCompactC3'
const SCALE = 2
const SIDE = 16
/** Long enough for the first run to download the model as well. */
const TIMEOUT_MS = 120_000
const GPU_DEVICE =
  /deviceType\s*=\s*PHYSICAL_DEVICE_TYPE_(DISCRETE|INTEGRATED|VIRTUAL)_GPU/

/** Whether Vulkan reports a real GPU here; software renderers do not count. */
function hasVulkanGpu(): boolean {
  const result = spawnSync('vulkaninfo', ['--summary'], { encoding: 'utf8' })
  return result.status === 0 && GPU_DEVICE.test(result.stdout)
}

let directory: string

beforeEach(async () => {
  directory = await mkdtemp(path.join(tmpdir(), 'upscale-gpu-'))
})

afterEach(async () => {
  await rm(directory, { recursive: true, force: true })
})

describe.runIf(hasVulkanGpu())('a real upscale on the GPU', () => {
  it(
    `upscales a ${SIDE}×${SIDE} image ${SCALE}× with the lightest upscale model`,
    async () => {
      const source = path.join(directory, 'in')
      const destination = path.join(directory, 'out')
      await mkdir(source)
      const input = path.join(source, 'tile.png')
      await sharp({
        create: {
          width: SIDE,
          height: SIDE,
          channels: 3,
          background: { r: 200, g: 80, b: 40 },
        },
      })
        .png()
        .toFile(input)
      const options = {
        source,
        destination,
        model: LIGHTEST_UPSCALE_MODEL,
        scale: SCALE,
      }
      const { model, scale } = resolveModel(parseUpscaleOptions(options))
      const engine = await createUpscaylEngine(
        path.resolve(MODELS_ROOT),
        model,
        scale,
      )

      try {
        const output = path.join(destination, 'tile.png')
        expect(await upscaleImages(options, engine.upscale)).toEqual([
          {
            source: input,
            output,
            width: SIDE * SCALE,
            height: SIDE * SCALE,
          },
        ])
        const written = await sharp(output).metadata()
        expect([written.width, written.height]).toEqual([
          SIDE * SCALE,
          SIDE * SCALE,
        ])
      } finally {
        engine.close()
      }
    },
    TIMEOUT_MS,
  )
})
