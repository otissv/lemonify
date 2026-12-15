import { describe, expect, it } from 'vitest'

import { AiToolId } from '@/features/ai/ai-tools'

import {
  AiToolRegistry,
  generativeFillEntry,
  upscaleEntry,
} from '../../ai/ai-tool-registry.ts'
import type { AiEngine } from '../../ai/ai-engine.ts'
import { CpuReason } from '../../ai/placed-sessions.ts'
import { FakeAiEngine } from '../../testing/fakes.ts'
import { job } from '../../dao/contract/job-dao.contract.ts'
import type { JobContext } from '../job-handler.ts'
import { runAiBatch } from './ai-batch.ts'

const SETTINGS = { model: 'm', scale: 4, iterations: 1, tta: false }

function context(said: CpuReason[]): JobContext {
  return {
    signal: new AbortController().signal,
    setProgress() {},
    ranOnCpu(reason) {
      said.push(reason)
    },
  }
}

describe('runAiBatch', () => {
  it('tells every Job of the batch when the model ran on the CPU (AI tools decision 49)', async () => {
    const engine: AiEngine = {
      run(_batch, _onProgress, onCpu) {
        onCpu?.(CpuReason.RanOut)
        return { result: Promise.resolve([]), cancel() {} }
      },
    }
    const first: CpuReason[] = []
    const second: CpuReason[] = []
    await runAiBatch(
      new AiToolRegistry([{ ...upscaleEntry(new FakeAiEngine()), engine }]),
      AiToolId.Upscale,
      SETTINGS,
      [
        {
          item: { job: job({ id: 'a' }), context: context(first) },
          input: 'a.png',
          output: 'a-out.png',
        },
        {
          item: { job: job({ id: 'b' }), context: context(second) },
          input: 'b.png',
          output: 'b-out.png',
        },
      ],
    )
    expect(first).toEqual([CpuReason.RanOut])
    expect(second).toEqual([CpuReason.RanOut])
  })

  it("frees the other engines' graphics memory before a tool that holds the GPU alone runs, and not before others (decision 101)", async () => {
    const events: string[] = []
    const other: AiEngine = {
      run() {
        events.push('upscale runs')
        return { result: Promise.resolve([]), cancel() {} }
      },
      async releaseGpu() {
        events.push('upscale frees the GPU')
      },
    }
    const fill: AiEngine = {
      run() {
        events.push('fill runs')
        return { result: Promise.resolve([]), cancel() {} }
      },
    }
    const registry = new AiToolRegistry([
      { ...upscaleEntry(new FakeAiEngine()), engine: other },
      generativeFillEntry(fill),
    ])
    const entry = (id: string) => ({
      item: { job: job({ id }), context: context([]) },
      input: `${id}.png`,
      output: `${id}-out.png`,
    })
    await runAiBatch(registry, AiToolId.Upscale, SETTINGS, [entry('a')])
    await runAiBatch(
      registry,
      AiToolId.GenerativeFill,
      {
        model: 'kandinsky-2-2',
        area: { left: 0, top: 0, width: 1, height: 1, png: 'x' },
        prompt: 'a bench',
        seed: 1,
      },
      [entry('b')],
    )
    expect(events).toEqual([
      'upscale runs',
      'upscale frees the GPU',
      'fill runs',
    ])
  })
})
