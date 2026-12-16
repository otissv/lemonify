import { beforeEach, describe, expect, it, vi } from 'vitest'

import {
  AiRunPlace,
  NO_WEBGPU,
  ToolRunChoice,
} from '@/features/ai/ai-run-place'
import { AiToolId } from '@/features/ai/ai-tools'
import { DepthRunPhase } from '@/features/portrait-focus/portrait-depth-run'
import {
  cancelPortraitDepth,
  startPortraitDepth,
} from '@/features/portrait-focus/portrait-depth-start'
import { usePortraitDepthStore } from '@/store/portrait-depth-store'
import { useUiStore } from '@/store/ui-store'

const run = vi.hoisted(() => ({
  runPortraitDepth: vi.fn(),
  webGpuAvailable: vi.fn(),
}))

vi.mock('@/features/portrait-focus/portrait-depth-run', async (original) => ({
  ...(await original<
    typeof import('@/features/portrait-focus/portrait-depth-run')
  >()),
  runPortraitDepth: run.runPortraitDepth,
}))
vi.mock('@/features/ai/browser-onnx', () => ({
  webGpuAvailable: run.webGpuAvailable,
}))

const TARGET = { documentId: 'doc', stepId: 'focus-1' }

describe('working out a Portrait focus depth on the page (AI tools decisions 25, 28 and 30)', () => {
  beforeEach(() => {
    run.runPortraitDepth.mockReset()
    run.webGpuAvailable.mockResolvedValue(true)
    usePortraitDepthStore.setState({ runs: {}, failures: {} })
    useUiStore.setState({ aiRunPlace: AiRunPlace.Server, aiToolRunChoices: {} })
  })

  it('works it out on the server unless the switches say this browser, and shows how far it has got', async () => {
    const seen: unknown[] = []
    run.runPortraitDepth.mockImplementation(
      async (_target, _where, _signal, onProgress) => {
        onProgress(DepthRunPhase.Working, 0.5)
        seen.push(usePortraitDepthStore.getState().runs[TARGET.stepId])
      },
    )
    await startPortraitDepth(TARGET)
    expect(run.runPortraitDepth).toHaveBeenCalledWith(
      TARGET,
      { browser: false },
      expect.any(AbortSignal),
      expect.any(Function),
    )
    expect(seen).toEqual([
      { documentId: 'doc', phase: DepthRunPhase.Working, fraction: 0.5 },
    ])
    expect(usePortraitDepthStore.getState().runs).toEqual({})
    expect(usePortraitDepthStore.getState().failures).toEqual({})
  })

  it("works it out in this browser when Portrait focus's own switch says so", async () => {
    useUiStore.setState({
      aiToolRunChoices: { [AiToolId.PortraitFocus]: ToolRunChoice.Browser },
    })
    run.runPortraitDepth.mockResolvedValue(undefined)
    await startPortraitDepth(TARGET)
    expect(run.runPortraitDepth.mock.calls[0]?.[1]).toEqual({ browser: true })
  })

  it('says why when this browser has no WebGPU, and runs nothing', async () => {
    useUiStore.setState({ aiRunPlace: AiRunPlace.Browser })
    run.webGpuAvailable.mockResolvedValue(false)
    await startPortraitDepth(TARGET)
    expect(run.runPortraitDepth).not.toHaveBeenCalled()
    expect(usePortraitDepthStore.getState().failures[TARGET.stepId]).toBe(
      NO_WEBGPU,
    )
  })

  it('keeps why it failed for the step, and forgets it when it is worked out again', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {})
    run.runPortraitDepth.mockRejectedValueOnce(
      new Error('Run the AI steps before Portrait focus first.'),
    )
    await startPortraitDepth(TARGET)
    expect(usePortraitDepthStore.getState().failures[TARGET.stepId]).toBe(
      'Run the AI steps before Portrait focus first.',
    )
    run.runPortraitDepth.mockResolvedValueOnce(undefined)
    await startPortraitDepth(TARGET)
    expect(usePortraitDepthStore.getState().failures).toEqual({})
  })

  it('says only that it failed when the model fails in this browser', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {})
    useUiStore.setState({ aiRunPlace: AiRunPlace.Browser })
    run.runPortraitDepth.mockRejectedValueOnce(new Error('Out of GPU memory.'))
    await startPortraitDepth(TARGET)
    expect(usePortraitDepthStore.getState().failures[TARGET.stepId]).toBe(
      'The depth could not be worked out.',
    )
  })

  it('stops when cancelled, with nothing to report', async () => {
    let signal: AbortSignal | undefined
    run.runPortraitDepth.mockImplementation(
      (_target, _where, given: AbortSignal) => {
        signal = given
        return new Promise<void>((_resolve, reject) => {
          given.addEventListener('abort', () => reject(new Error('stopped')))
        })
      },
    )
    const started = startPortraitDepth(TARGET)
    await vi.waitFor(() => expect(signal).toBeDefined())
    cancelPortraitDepth(TARGET.stepId)
    await started
    expect(signal?.aborted).toBe(true)
    expect(usePortraitDepthStore.getState().runs).toEqual({})
    expect(usePortraitDepthStore.getState().failures).toEqual({})
  })
})
