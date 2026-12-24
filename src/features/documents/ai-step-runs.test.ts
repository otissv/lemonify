import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import { createQueryClient } from '@/features/app/query-client'
import {
  cancelAiRun,
  runPendingAiSteps,
} from '@/features/documents/ai-step-runs'
import { madeResultsChanged } from '@/features/documents/server-pictures'
import { givePreview } from '@/test/server-picture-fixtures'
import { AiRunPlace, NO_WEBGPU } from '@/features/ai/ai-run-place'
import { AiToolId } from '@/features/ai/ai-tools'
import { pendingAiStepTool } from '@/features/ai/browser-ai-step-client'
import { runAiStepInBrowser } from '@/features/ai/browser-ai-step-run'
import { webGpuAvailable } from '@/features/ai/browser-onnx'
import { followJob, waitForJob } from '@/features/jobs/follow-job'
import { nextPendingAiStep } from '@/features/documents/pending-ai-steps'
import { EngineStatus } from '@/features/render-engine/engine-kind'
import { renderEngine } from '@/features/render-engine/use-render-engine'
import { requestAiStep, requestPreview } from '@/features/render/renders-client'
import { JobKind, JobState } from '@/server/jobs/job-types'
import type { JobView } from '@/features/jobs/job-view'
import { usePipelineStore } from '@/store/pipeline-store'
import { resetStores } from '@/store/reset-stores'
import { useUiStore } from '@/store/ui-store'

vi.mock('@/features/render/renders-client', () => ({
  requestPreview: vi.fn(),
  requestThumbnails: vi.fn(),
  requestAiStep: vi.fn(),
}))
vi.mock('@/features/documents/server-pictures', async (original) => ({
  ...(await original<typeof import('@/features/documents/server-pictures')>()),
  madeResultsChanged: vi.fn(),
}))
vi.mock('@/features/documents/pending-ai-steps', () => ({
  nextPendingAiStep: vi.fn(),
}))
vi.mock('@/features/jobs/follow-job', () => ({
  followJob: vi.fn(),
  waitForJob: vi.fn(),
}))
vi.mock('@/features/jobs/jobs-client', () => ({ cancelJob: vi.fn() }))
vi.mock('@/features/ai/browser-ai-step-client', () => ({
  pendingAiStepTool: vi.fn(),
}))
vi.mock('@/features/ai/browser-ai-step-run', () => ({
  runAiStepInBrowser: vi.fn(),
}))
vi.mock('@/features/ai/browser-onnx', () => ({ webGpuAvailable: vi.fn() }))

const UPSCALE_TOOL = {
  tool: AiToolId.Upscale,
  settings: { model: 'm', scale: 2, iterations: 1, tta: false },
} as const
const DENOISE_TOOL = {
  tool: AiToolId.Denoise,
  settings: { model: 'scunet-real-psnr' },
} as const

function job(
  kind: JobKind,
  state: JobState,
  result: JobView['result'] = null,
  error: string | null = null,
): JobView {
  return {
    id: `${kind}-job`,
    kind,
    state,
    progress: 1,
    ranOnCpu: false,
    result,
    error,
    documentId: 'd1',
    workflowRunId: null,
    createdAt: '2026-01-01T00:00:00.000Z',
    startedAt: null,
    finishedAt: null,
  }
}

let client = createQueryClient()

describe('runPendingAiSteps', () => {
  beforeEach(() => {
    client = createQueryClient()
    resetStores()
    vi.resetAllMocks()
    vi.spyOn(renderEngine, 'status').mockReturnValue(EngineStatus.Server)
    vi.mocked(pendingAiStepTool).mockResolvedValue(UPSCALE_TOOL)
    vi.mocked(webGpuAvailable).mockResolvedValue(true)
  })

  afterEach(() => {
    vi.restoreAllMocks()
  })

  describe('with the Browser switch on (AI tools decision 38)', () => {
    beforeEach(() => {
      vi.mocked(renderEngine.status).mockReturnValue(EngineStatus.WebGpu)
      useUiStore.getState().setAiRunPlace(AiRunPlace.Browser)
      vi.mocked(pendingAiStepTool).mockResolvedValue(DENOISE_TOOL)
      vi.mocked(nextPendingAiStep)
        .mockResolvedValueOnce('a')
        .mockResolvedValueOnce(undefined)
    })

    it('works a tool that runs in the browser out there, showing its progress, and queues no Job', async () => {
      const seen: unknown[] = []
      vi.mocked(runAiStepInBrowser).mockImplementation(async (_tool, run) => {
        run.onDownload(0.5)
        seen.push(usePipelineStore.getState().aiRuns.d1)
        run.onWork(0.25)
        seen.push(usePipelineStore.getState().aiRuns.d1)
      })
      await runPendingAiSteps(client, 'd1')
      expect(pendingAiStepTool).toHaveBeenCalledWith({
        documentId: 'd1',
        stepId: 'a',
      })
      expect(vi.mocked(runAiStepInBrowser).mock.calls[0]?.[0]).toEqual(
        DENOISE_TOOL,
      )
      expect(requestAiStep).not.toHaveBeenCalled()
      expect(seen).toMatchObject([
        { stepId: 'a', state: 'starting', progress: 0.5, jobId: null },
        { stepId: 'a', state: JobState.Running, progress: 0.25 },
      ])
      expect(usePipelineStore.getState().aiRuns.d1).toBeUndefined()
      expect(madeResultsChanged).toHaveBeenCalledTimes(1)
    })

    it('runs a tool that runs only on the server there', async () => {
      vi.mocked(pendingAiStepTool).mockResolvedValue(UPSCALE_TOOL)
      vi.mocked(requestAiStep).mockResolvedValue(
        job(JobKind.AiStep, JobState.Waiting),
      )
      vi.mocked(followJob).mockResolvedValue(
        job(JobKind.AiStep, JobState.Done, {
          kind: JobKind.AiStep,
          resultId: 'r',
        }),
      )
      await runPendingAiSteps(client, 'd1')
      expect(runAiStepInBrowser).not.toHaveBeenCalled()
      expect(requestAiStep).toHaveBeenCalledTimes(1)
    })

    it('says why when this browser has no WebGPU, running nothing', async () => {
      vi.mocked(webGpuAvailable).mockResolvedValue(false)
      await runPendingAiSteps(client, 'd1')
      expect(runAiStepInBrowser).not.toHaveBeenCalled()
      expect(requestAiStep).not.toHaveBeenCalled()
      expect(usePipelineStore.getState().aiRuns.d1).toMatchObject({
        stepId: 'a',
        state: JobState.Failed,
        error: NO_WEBGPU,
      })
    })

    it('says only that the step failed when the browser run fails', async () => {
      vi.mocked(runAiStepInBrowser).mockRejectedValue(
        new Error('Out of GPU memory.'),
      )
      await runPendingAiSteps(client, 'd1')
      expect(usePipelineStore.getState().aiRuns.d1).toMatchObject({
        state: JobState.Failed,
        error: 'The AI step could not be run.',
      })
    })

    it('stops the browser run when it is cancelled, leaving no error', async () => {
      vi.mocked(runAiStepInBrowser).mockImplementation(
        (_tool, run) =>
          new Promise((_resolve, reject) => {
            run.onWork(0.1)
            run.signal.addEventListener('abort', () =>
              reject(run.signal.reason),
            )
            void cancelAiRun('d1')
          }),
      )
      await runPendingAiSteps(client, 'd1')
      expect(usePipelineStore.getState().aiRuns.d1).toBeUndefined()
      expect(nextPendingAiStep).toHaveBeenCalledTimes(1)
    })
  })

  it('takes the next step from the browser’s plan while an engine draws the canvas, renewing no server picture', async () => {
    vi.mocked(renderEngine.status).mockReturnValue(EngineStatus.WebGpu)
    vi.mocked(nextPendingAiStep)
      .mockResolvedValueOnce('a')
      .mockResolvedValueOnce('b')
      .mockResolvedValueOnce(undefined)
    vi.mocked(requestAiStep).mockImplementation(({ stepId }) =>
      Promise.resolve(job(JobKind.AiStep, JobState.Waiting, null, stepId)),
    )
    vi.mocked(followJob).mockResolvedValue(
      job(JobKind.AiStep, JobState.Done, {
        kind: JobKind.AiStep,
        resultId: 'r',
      }),
    )

    await runPendingAiSteps(client, 'd1')

    const ran = vi
      .mocked(requestAiStep)
      .mock.calls.map(([{ stepId }]) => stepId)
    expect(ran).toEqual(['a', 'b'])
    expect(nextPendingAiStep).toHaveBeenCalledWith(client, 'd1')
    expect(requestPreview).not.toHaveBeenCalled()
  })

  it('runs each pending step in turn, renewing the picture between them', async () => {
    givePreview(client, 'd1', { pendingStepIds: ['a', 'b'] })
    vi.mocked(requestAiStep).mockImplementation(({ stepId }) =>
      Promise.resolve(job(JobKind.AiStep, JobState.Waiting, null, stepId)),
    )
    vi.mocked(requestPreview).mockResolvedValue(
      job(JobKind.Preview, JobState.Waiting),
    )
    let previews = 0
    vi.mocked(followJob).mockResolvedValue(
      job(JobKind.AiStep, JobState.Done, {
        kind: JobKind.AiStep,
        resultId: 'r',
      }),
    )
    vi.mocked(waitForJob).mockImplementation(() => {
      previews += 1
      return Promise.resolve(
        job(JobKind.Preview, JobState.Done, {
          kind: JobKind.Preview,
          key: `k${previews}`,
          width: 10,
          height: 10,
          pendingStepIds: previews === 1 ? ['b'] : [],
          waitingLayerIds: [],
          outOfDateDepthIds: [],
          problems: [],
        }),
      )
    })
    await runPendingAiSteps(client, 'd1')
    const ran = vi
      .mocked(requestAiStep)
      .mock.calls.map(([{ stepId }]) => stepId)
    expect(ran).toEqual(['a', 'b'])
    expect(usePipelineStore.getState().aiRuns.d1).toBeUndefined()
    expect(madeResultsChanged).toHaveBeenCalledTimes(2)
  })

  it('stops and shows the reason when a step fails', async () => {
    givePreview(client, 'd1', { pendingStepIds: ['a', 'b'] })
    vi.mocked(requestAiStep).mockResolvedValue(
      job(JobKind.AiStep, JobState.Waiting),
    )
    vi.mocked(followJob).mockResolvedValue(
      job(JobKind.AiStep, JobState.Failed, null, 'No GPU.'),
    )
    await runPendingAiSteps(client, 'd1')
    expect(requestAiStep).toHaveBeenCalledTimes(1)
    expect(usePipelineStore.getState().aiRuns.d1).toMatchObject({
      stepId: 'a',
      state: JobState.Failed,
      error: 'No GPU.',
    })
  })

  it('stops when the picture after a step cannot be made, rather than run the step again', async () => {
    givePreview(client, 'd1', { pendingStepIds: ['a', 'b'] })
    vi.mocked(requestAiStep).mockResolvedValue(
      job(JobKind.AiStep, JobState.Waiting),
    )
    vi.mocked(followJob).mockResolvedValue(
      job(JobKind.AiStep, JobState.Done, {
        kind: JobKind.AiStep,
        resultId: 'r',
      }),
    )
    vi.mocked(requestPreview).mockRejectedValue(new Error('offline'))

    await runPendingAiSteps(client, 'd1')

    expect(requestAiStep).toHaveBeenCalledTimes(1)
  })
})
