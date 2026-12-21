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
    browser: 'chromium',
    engine: 'webgpu',
    browserArgs: ['--enable-unsafe-webgpu'],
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
    drags: {
      spread: {
        strokeMs: 30000,
        fps: 41.2,
        medianGapMs: 22,
        maxGapMs: 310,
        settleMs: 95,
        worstSecondFps: 8,
      },
      scribble: {
        strokeMs: 30000,
        fps: 29.6,
        medianGapMs: 34,
        maxGapMs: 120,
        settleMs: 60,
        worstSecondFps: 17,
      },
    },
    gate: {
      minimumFps: 58.9,
      failures: ['stroke 2: 36 fps', 'spread drag, worst second: 8 fps'],
    },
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

  it('keeps a run of some parts as it was painted', async () => {
    const scribbleOnly = record({
      strokes: [],
      drags: { scribble: record().drags.scribble },
    })
    await appendRun(log, scribbleOnly)
    expect(await readRuns(log)).toEqual([scribbleOnly])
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
    expect(text).toContain('chromium webgpu')
    expect(text).toContain('intel gen-12lp')
    expect(text).toContain('87414b0')
    expect(text).toMatch(/first stroke\s+56 fps/)
    expect(text).toMatch(/last stroke\s+20 fps/)
    expect(text).toMatch(/median\s+36 fps/)
    expect(text).toMatch(/slowest stroke\s+7300 ms/)
    expect(text).toMatch(/longest settle\s+51 ms/)
    expect(text).toMatch(/spread drag\s+30 s, 41.2 fps, worst second 8 fps/)
    expect(text).toMatch(/scribble drag\s+30 s, 29.6 fps, worst second 17 fps/)
    expect(text).toMatch(/gate\s+FAILED, needs 58.9 fps/)
    expect(text).toContain('stroke 2: 36 fps')
    expect(text).toContain('spread drag, worst second: 8 fps')
  })

  it('names Firefox in its summary', () => {
    expect(
      summarise(record({ browser: 'firefox', engine: 'webgl2' })),
    ).toContain('firefox webgl2')
  })

  it('says only what a run of some parts painted', () => {
    const scribbleOnly = record({
      strokes: [],
      drags: { scribble: record().drags.scribble },
      gate: { minimumFps: 58.9, failures: ['scribble drag: 29.6 fps'] },
    })
    const text = summarise(scribbleOnly)
    expect(text).toMatch(/scribble drag\s+30 s, 29.6 fps, worst second 17 fps/)
    expect(text).not.toMatch(/spread drag|first stroke|median/)
  })

  it('says the gate passed when nothing fell below it', () => {
    const text = summarise(record({ gate: { minimumFps: 58.9, failures: [] } }))
    expect(text).toMatch(/gate\s+passed, needs 58.9 fps/)
  })
})
