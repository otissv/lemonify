// @vitest-environment node
import { execFile } from 'node:child_process'
import { promisify } from 'node:util'

import { describe, expect, it } from 'vitest'

import { createPictureModels } from '../ai/picture-models.ts'
import { WORKER_EXEC_ARGV } from '../worker/fork-worker.ts'
import { FakeCaptionEngine } from './fakes.ts'

const run = promisify(execFile)
const MODEL_ADDRESS = 'https://models.example/model.onnx'
const REFUSED = /A test tried to download/
const THREADS = 1

/** What a process started as the workers and the CLI are prints for `code`. */
async function inChildProcess(code: string): Promise<string> {
  const { stdout } = await run(process.execPath, [
    ...WORKER_EXEC_ARGV,
    '--input-type=module',
    '--eval',
    code,
  ])
  return stdout.trim()
}

describe('the models in the tests', () => {
  it('are stand-ins', () => {
    expect(createPictureModels(THREADS).captionEngine).toBeInstanceOf(
      FakeCaptionEngine,
    )
  })

  it('are stand-ins in the processes a test starts', async () => {
    const names = await inChildProcess(`
      const { createPictureModels } = await import('@/server/ai/picture-models')
      const models = createPictureModels(${THREADS})
      console.log(Object.values(models).map((model) => model.constructor.name).join())
    `)
    expect(names).toBe(
      'FakeSearchEngine,FakeCaptionEngine,FakeTextReadingEngine',
    )
  })

  it('are never downloaded', async () => {
    await expect(fetch(MODEL_ADDRESS)).rejects.toThrow(REFUSED)
    const refusal = await inChildProcess(`
      await fetch('${MODEL_ADDRESS}').catch((error) => console.log(error.message))
    `)
    expect(refusal).toMatch(REFUSED)
  })
})
