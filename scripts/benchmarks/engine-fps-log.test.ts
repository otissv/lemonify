import { mkdtemp, readFile, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import path from 'node:path'

import { afterEach, beforeEach, describe, expect, it } from 'vitest'

import { appendRun, readRuns, summarise } from './engine-fps-log.ts'
import type { EngineRunRecord } from './engine-fps-log.ts'

function record(overrides: Partial<EngineRunRecord> = {}): EngineRunRecord {
  return {
    at: '2026-12-04T10:00:00.000Z',
    commit: '87414b0',
    engine: 'webgpu',
    chromiumArgs: ['--enable-unsafe-webgpu'],
    adapter: 'intel gen-12lp',
    webglRenderer: 'ANGLE (Intel)',
    animationFps: 62,
    strokes: [
      { strokeMs: 2800, fps: 56, medianGapMs: 16, maxGapMs: 55, settleMs: 51 },
      { strokeMs: 4400, fps: 36, medianGapMs: 26, maxGapMs: 83, settleMs: 43 },
      {
        strokeMs: 7300,
        fps: 20,
        medianGapMs: 48,
        maxGapMs: 132,
        settleMs: null,
      },
    ],
    ...overrides,
  }
}

describe('the benchmark log', () => {
  let folder: string
  let log: string

  beforeEach(async () => {
    folder = await mkdtemp(path.join(tmpdir(), 'engine-fps-'))
    log = path.join(folder, 'nested', 'engine-fps.jsonl')
  })

  afterEach(async () => {
    await rm(folder, { recursive: true, force: true })
  })

  it('appends each run as one line, making the folder, and keeps the earlier runs', async () => {
    await appendRun(log, record({ engine: 'webgl2' }))
    await appendRun(log, record())
    const lines = (await readFile(log, 'utf8')).trimEnd().split('\n')
    expect(lines).toHaveLength(2)
    expect(await readRuns(log)).toEqual([
      record({ engine: 'webgl2' }),
      record(),
    ])
  })

  it('reads no runs when there is no log yet', async () => {
    expect(await readRuns(log)).toEqual([])
  })

  it('refuses a log line that is not a run, naming the line', async () => {
    await appendRun(log, record())
    await import('node:fs/promises').then((fs) =>
      fs.appendFile(log, '{"engine":"metal"}\n'),
    )
    await expect(readRuns(log)).rejects.toThrow(/line 2/)
  })
})

describe('summarise', () => {
  it('gives the engine, the GPU, the first and last frame rates, the median and the slowest stroke', () => {
    const text = summarise(record())
    expect(text).toContain('webgpu')
    expect(text).toContain('intel gen-12lp')
    expect(text).toContain('87414b0')
    expect(text).toMatch(/first stroke\s+56 fps/)
    expect(text).toMatch(/last stroke\s+20 fps/)
    expect(text).toMatch(/median\s+36 fps/)
    expect(text).toMatch(/slowest stroke\s+7300 ms/)
    expect(text).toMatch(/longest settle\s+51 ms/)
  })
})
