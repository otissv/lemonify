import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import {
  cancelAiRun,
  refreshPreview,
  refreshThumbnails,
  runPendingAiSteps,
} from '@/features/documents/document-render-sync'
import { AiRunPlace, NO_WEBGPU } from '@/features/ai/ai-run-place'
import { AiToolId } from '@/features/ai/ai-tools'
import { pendingAiStepTool } from '@/features/ai/browser-ai-step-functions'
import { runAiStepInBrowser } from '@/features/ai/browser-ai-step-run'
import { webGpuAvailable } from '@/features/ai/browser-onnx'
import { followJob, waitForJob } from '@/features/jobs/follow-job'
import { nextPendingAiStep } from '@/features/documents/pending-ai-steps'
import { EngineStatus } from '@/features/render-engine/engine-kind'
import { renderEngine } from '@/features/render-engine/use-render-engine'
import {
  requestAiStep,
  requestPreview,
  requestThumbnails,
} from '@/features/render/render-functions'
import { JobKind, JobState } from '@/server/jobs/job-types'
import type { JobView } from '@/server/services/job-service'
import { useLibraryStore } from '@/store/library-store'
import { usePipelineStore } from '@/store/pipeline-store'
import { useBrowserPictureStore } from '@/store/browser-picture-store'
import { PreviewStatus } from '@/features/documents/document-render'
import { resetStores } from '@/store/reset-stores'
import { StepViewPart } from '@/features/overlay/step-view'
import { useUiStore } from '@/store/ui-store'
import { createSharpStep } from '@/features/pipeline/pipeline'
import {
  DOCUMENT_ID,
  documentView,
  loadDocumentIntoEditor,
} from '@/test/document-fixtures'

vi.mock('@/features/render/render-functions', () => ({
  requestPreview: vi.fn(),
  requestThumbnails: vi.fn(),
  requestAiStep: vi.fn(),
}))
vi.mock('@/features/documents/pending-ai-steps', () => ({
  nextPendingAiStep: vi.fn(),
}))
vi.mock('@/features/jobs/follow-job', () => ({
  followJob: vi.fn(),
  waitForJob: vi.fn(),
}))
vi.mock('@/features/jobs/job-functions', () => ({ cancelJob: vi.fn() }))
vi.mock('@/features/ai/browser-ai-step-functions', () => ({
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

const SIGNAL = new AbortController().signal

describe('refreshPreview', () => {
  beforeEach(() => {
    resetStores()
    vi.resetAllMocks()
    vi.mocked(requestPreview).mockResolvedValue(
      job(JobKind.Preview, JobState.Waiting),
    )
  })

  it('shows the picture a finished preview made, and the steps still waiting for the AI', async () => {
    vi.mocked(waitForJob).mockResolvedValue(
      job(JobKind.Preview, JobState.Done, {
        kind: JobKind.Preview,
        key: 'k1',
        width: 4000,
        height: 3000,
        pendingStepIds: ['s2'],
        waitingLayerIds: [],
        outOfDateDepthIds: [],
        problems: [{ stepId: 's3', message: 'Needs width.' }],
      }),
    )
    await refreshPreview('d1', SIGNAL)
    expect(usePipelineStore.getState().previews.d1).toEqual({
      status: PreviewStatus.Ready,
      key: 'k1',
      size: { width: 4000, height: 3000 },
      view: undefined,
      pendingStepIds: ['s2'],
      waitingLayerIds: [],
      outOfDateDepthIds: [],
      problems: [{ stepId: 's3', message: 'Needs width.' }],
    })
  })

  describe('with a tool that draws on the picture', () => {
    const extract = createSharpStep('extract')
    const blur = createSharpStep('blur')

    function ready(width: number, height: number) {
      return job(JobKind.Preview, JobState.Done, {
        kind: JobKind.Preview,
        key: 'k',
        width,
        height,
        pendingStepIds: [],
        waitingLayerIds: [],
        outOfDateDepthIds: [],
        problems: [],
      })
    }

    beforeEach(() => {
      loadDocumentIntoEditor(documentView([blur, extract]))
    })

    it('asks for the picture before the selected step and remembers which it is', async () => {
      useUiStore.getState().selectStep(DOCUMENT_ID, extract.id)
      vi.mocked(waitForJob).mockResolvedValue(ready(500, 400))

      await refreshPreview(DOCUMENT_ID, SIGNAL)

      expect(requestPreview).toHaveBeenCalledWith({
        data: { documentId: DOCUMENT_ID, beforeStepId: extract.id },
      })
      expect(usePipelineStore.getState().previews[DOCUMENT_ID]).toMatchObject({
        size: { width: 500, height: 400 },
        view: { stepId: extract.id, part: 'tool' },
      })
    })

    it('asks for the picture the step leaves when its result is chosen', async () => {
      useUiStore.getState().selectStep(DOCUMENT_ID, extract.id)
      useUiStore.getState().setStepView(DOCUMENT_ID, StepViewPart.Output)
      vi.mocked(waitForJob).mockResolvedValue(ready(300, 200))

      await refreshPreview(DOCUMENT_ID, SIGNAL)

      expect(requestPreview).toHaveBeenCalledWith({
        data: { documentId: DOCUMENT_ID, throughStepId: extract.id },
      })
      expect(usePipelineStore.getState().previews[DOCUMENT_ID]).toMatchObject({
        size: { width: 300, height: 200 },
        view: { stepId: extract.id, part: 'output' },
      })
    })

    it('asks for the whole document when the selected step has no such tool, or none is selected', async () => {
      vi.mocked(waitForJob).mockResolvedValue(ready(500, 400))

      await refreshPreview(DOCUMENT_ID, SIGNAL)
      useUiStore.getState().selectStep(DOCUMENT_ID, blur.id)
      await refreshPreview(DOCUMENT_ID, SIGNAL)

      for (const [call] of vi.mocked(requestPreview).mock.calls) {
        expect(call.data.beforeStepId).toBeUndefined()
      }
      expect(
        usePipelineStore.getState().previews[DOCUMENT_ID]?.view,
      ).toBeUndefined()
    })

    it('keeps the picture, its size and which it is while the next one is made and if it fails', async () => {
      useUiStore.getState().selectStep(DOCUMENT_ID, extract.id)
      vi.mocked(waitForJob).mockResolvedValueOnce(ready(500, 400))
      await refreshPreview(DOCUMENT_ID, SIGNAL)

      vi.mocked(waitForJob).mockResolvedValueOnce(
        job(JobKind.Preview, JobState.Failed, null, 'Broken.'),
      )
      await refreshPreview(DOCUMENT_ID, SIGNAL)

      expect(usePipelineStore.getState().previews[DOCUMENT_ID]).toMatchObject({
        status: PreviewStatus.Failed,
        key: 'k',
        size: { width: 500, height: 400 },
        view: { stepId: extract.id, part: 'tool' },
      })
    })
  })

  it('keeps the last picture and says why when the preview fails', async () => {
    usePipelineStore.getState().setPreview('d1', {
      status: PreviewStatus.Ready,
      key: 'old',
      pendingStepIds: [],
      waitingLayerIds: [],
      outOfDateDepthIds: [],
      problems: [],
    })
    vi.mocked(waitForJob).mockResolvedValue(
      job(JobKind.Preview, JobState.Failed, null, 'The image is damaged.'),
    )
    await refreshPreview('d1', SIGNAL)
    expect(usePipelineStore.getState().previews.d1).toMatchObject({
      status: PreviewStatus.Failed,
      key: 'old',
      error: 'The image is damaged.',
    })
  })

  it('ignores a preview a newer request replaced', async () => {
    vi.mocked(waitForJob).mockResolvedValue(
      job(JobKind.Preview, JobState.Cancelled),
    )
    await refreshPreview('d1', SIGNAL)
    expect(usePipelineStore.getState().previews.d1?.status).toBe(
      PreviewStatus.Rendering,
    )
  })
})

describe('refreshThumbnails', () => {
  beforeEach(() => {
    resetStores()
    vi.resetAllMocks()
  })

  it('asks for the picture before each step a tool draws on, and keeps both kinds', async () => {
    const extract = createSharpStep('extract')
    loadDocumentIntoEditor(documentView([createSharpStep('blur'), extract]))
    vi.mocked(requestThumbnails).mockResolvedValue(
      job(JobKind.Thumbnail, JobState.Waiting),
    )
    const thumbnails = [
      { stepId: extract.id, key: 'after' },
      { stepId: extract.id, key: 'before', before: true as const },
    ]
    vi.mocked(waitForJob).mockResolvedValue(
      job(JobKind.Thumbnail, JobState.Done, {
        kind: JobKind.Thumbnail,
        thumbnails,
        tiles: [],
      }),
    )

    await refreshThumbnails(DOCUMENT_ID, undefined, SIGNAL)

    expect(requestThumbnails).toHaveBeenCalledWith({
      data: { documentId: DOCUMENT_ID, beforeStepIds: [extract.id] },
    })
    expect(usePipelineStore.getState().thumbnails[DOCUMENT_ID]).toEqual(
      thumbnails,
    )
  })

  it('asks only for what the engine leaves to the server, and keeps the pictures as tiles it starts on (decisions 12 and 36)', async () => {
    const median = createSharpStep('median')
    loadDocumentIntoEditor(documentView([median, createSharpStep('flip')]))
    vi.mocked(requestThumbnails).mockResolvedValue(
      job(JobKind.Thumbnail, JobState.Waiting),
    )
    const thumbnails = [{ stepId: median.id, key: 'after' }]
    const tiles = [
      { stepId: median.id, key: 'k'.repeat(64), size: { width: 4, height: 3 } },
    ]
    vi.mocked(waitForJob).mockResolvedValue(
      job(JobKind.Thumbnail, JobState.Done, {
        kind: JobKind.Thumbnail,
        thumbnails,
        tiles,
      }),
    )
    const ask = {
      stepIds: [median.id],
      beforeStepIds: [],
      tileStepIds: [median.id],
    }

    await refreshThumbnails(DOCUMENT_ID, ask, SIGNAL)

    expect(requestThumbnails).toHaveBeenCalledWith({
      data: { documentId: DOCUMENT_ID, ...ask },
    })
    expect(usePipelineStore.getState().thumbnails[DOCUMENT_ID]).toEqual(
      thumbnails,
    )
    expect(
      useBrowserPictureStore.getState().thumbnailTiles[DOCUMENT_ID],
    ).toEqual(tiles)
  })
})

describe('runPendingAiSteps', () => {
  beforeEach(() => {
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
      await runPendingAiSteps('d1')
      expect(pendingAiStepTool).toHaveBeenCalledWith({
        data: { documentId: 'd1', stepId: 'a' },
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
      expect(useLibraryStore.getState().resultsVersion).toBe(1)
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
      await runPendingAiSteps('d1')
      expect(runAiStepInBrowser).not.toHaveBeenCalled()
      expect(requestAiStep).toHaveBeenCalledTimes(1)
    })

    it('says why when this browser has no WebGPU, running nothing', async () => {
      vi.mocked(webGpuAvailable).mockResolvedValue(false)
      await runPendingAiSteps('d1')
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
      await runPendingAiSteps('d1')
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
      await runPendingAiSteps('d1')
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
    vi.mocked(requestAiStep).mockImplementation(({ data }) =>
      Promise.resolve(job(JobKind.AiStep, JobState.Waiting, null, data.stepId)),
    )
    vi.mocked(followJob).mockResolvedValue(
      job(JobKind.AiStep, JobState.Done, {
        kind: JobKind.AiStep,
        resultId: 'r',
      }),
    )

    await runPendingAiSteps('d1')

    const ran = vi
      .mocked(requestAiStep)
      .mock.calls.map(([{ data }]) => data.stepId)
    expect(ran).toEqual(['a', 'b'])
    expect(nextPendingAiStep).toHaveBeenCalledWith('d1')
    expect(requestPreview).not.toHaveBeenCalled()
  })

  it('runs each pending step in turn, renewing the picture between them', async () => {
    usePipelineStore.getState().setPreview('d1', {
      status: PreviewStatus.Ready,
      key: 'k',
      pendingStepIds: ['a', 'b'],
      waitingLayerIds: [],
      outOfDateDepthIds: [],
      problems: [],
    })
    vi.mocked(requestAiStep).mockImplementation(({ data }) =>
      Promise.resolve(job(JobKind.AiStep, JobState.Waiting, null, data.stepId)),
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
    await runPendingAiSteps('d1')
    const ran = vi
      .mocked(requestAiStep)
      .mock.calls.map(([{ data }]) => data.stepId)
    expect(ran).toEqual(['a', 'b'])
    expect(usePipelineStore.getState().aiRuns.d1).toBeUndefined()
    expect(useLibraryStore.getState().resultsVersion).toBe(2)
  })

  it('stops and shows the reason when a step fails', async () => {
    usePipelineStore.getState().setPreview('d1', {
      status: PreviewStatus.Ready,
      key: 'k',
      pendingStepIds: ['a', 'b'],
      waitingLayerIds: [],
      outOfDateDepthIds: [],
      problems: [],
    })
    vi.mocked(requestAiStep).mockResolvedValue(
      job(JobKind.AiStep, JobState.Waiting),
    )
    vi.mocked(followJob).mockResolvedValue(
      job(JobKind.AiStep, JobState.Failed, null, 'No GPU.'),
    )
    await runPendingAiSteps('d1')
    expect(requestAiStep).toHaveBeenCalledTimes(1)
    expect(usePipelineStore.getState().aiRuns.d1).toMatchObject({
      stepId: 'a',
      state: JobState.Failed,
      error: 'No GPU.',
    })
  })
})
