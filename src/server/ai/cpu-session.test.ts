import { describe, expect, it, vi } from 'vitest'

import { createCpuSession } from './cpu-session.ts'

type Ort = Parameters<typeof createCpuSession>[0]

function fakeRuntime() {
  const create = vi.fn(async () => ({}))
  const ort = { InferenceSession: { create } } as unknown as Ort
  return { ort, create }
}

describe('createCpuSession', () => {
  it('loads the model on the CPU with no more than the threads given', async () => {
    const { ort, create } = fakeRuntime()

    await createCpuSession(ort, 'model.onnx', 5)

    expect(create).toHaveBeenCalledWith('model.onnx', {
      executionProviders: ['cpu'],
      graphOptimizationLevel: 'all',
      logSeverityLevel: 3,
      intraOpNumThreads: 5,
      interOpNumThreads: 1,
    })
  })

  it.each([0, -1, 1.5, Number.NaN])(
    'refuses %s threads, which ONNX Runtime would not hold to',
    async (threads) => {
      const { ort, create } = fakeRuntime()

      await expect(
        createCpuSession(ort, 'model.onnx', threads),
      ).rejects.toThrow(RangeError)
      expect(create).not.toHaveBeenCalled()
    },
  )
})
