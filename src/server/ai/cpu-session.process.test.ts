// @vitest-environment node
import { mkdtemp, rm } from 'node:fs/promises'
import os from 'node:os'
import path from 'node:path'

import sharp from 'sharp'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'

import { ONNX_MODELS_ROOT } from '@/lib/ai/onnx-models'

import { OnnxCaptionEngine } from './caption-engine.ts'

const LOAD_AND_RUN_MS = 900_000
const SIZE = 384
const THREADS = 2
/** Room for the main thread, which prepares the picture and picks each word. */
const OTHER_CORES = 1

describe('the threads of a model on the CPU', () => {
  const engine = new OnnxCaptionEngine({
    modelsRoot: path.resolve(ONNX_MODELS_ROOT),
    threads: THREADS,
  })
  let directory = ''
  let picture = ''

  beforeAll(async () => {
    directory = await mkdtemp(path.join(os.tmpdir(), 'cpu-session-process-'))
    picture = path.join(directory, 'red.png')
    await sharp({
      create: { width: SIZE, height: SIZE, channels: 3, background: '#d01010' },
    })
      .png()
      .toFile(picture)
    await engine.caption(picture)
  }, LOAD_AND_RUN_MS)

  afterAll(async () => {
    await engine.close()
    await rm(directory, { recursive: true, force: true })
  })

  it(
    'keep a caption within the cores it was given',
    async () => {
      const before = process.cpuUsage()
      const started = performance.now()
      await engine.caption(picture)
      const wallMs = performance.now() - started
      const { user, system } = process.cpuUsage(before)

      const cores = (user + system) / 1000 / wallMs
      expect(cores).toBeLessThan(THREADS + OTHER_CORES)
    },
    LOAD_AND_RUN_MS,
  )
})
