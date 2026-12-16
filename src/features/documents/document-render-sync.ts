import { PreviewStatus } from '@/features/documents/document-render'
import type { ServerThumbnailAsk } from '@/features/documents/document-render'
import { toolStepIds } from '@/features/overlay/tool-steps'
import {
  StepViewPart,
  previewPictureRequest,
  stepViewOf,
} from '@/features/overlay/step-view'
import type { StepView } from '@/features/overlay/step-view'
import { followJob, waitForJob } from '@/features/jobs/follow-job'
import { cancelJob } from '@/features/jobs/job-functions'
import {
  requestAiStep,
  requestPreview,
  requestThumbnails,
} from '@/features/render/render-functions'
import { NO_WEBGPU, runsInBrowser } from '@/features/ai/ai-run-place'
import type { AiWork } from '@/features/ai/ai-tools'
import { pendingAiStepTool } from '@/features/ai/browser-ai-step-functions'
import { runAiStepInBrowser } from '@/features/ai/browser-ai-step-run'
import { webGpuAvailable } from '@/features/ai/browser-onnx'
import type { AiRun } from '@/features/documents/document-render'
import { errorMessage } from '@/lib/error-message'
import { JobKind, JobState } from '@/server/jobs/job-types'
import { nextPendingAiStep } from '@/features/documents/pending-ai-steps'
import { EngineStatus } from '@/features/render-engine/engine-kind'
import { renderEngine } from '@/features/render-engine/use-render-engine'
import { useBrowserPictureStore } from '@/store/browser-picture-store'
import { useLibraryStore } from '@/store/library-store'
import { documentSession, usePipelineStore } from '@/store/pipeline-store'
import { useUiStore } from '@/store/ui-store'

const PREVIEW_FAILED = 'The picture could not be made.'
const AI_FAILED = 'The AI step could not be run.'

const aiControllers = new Map<string, AbortController>()
const browserRuns = new Map<string, AbortController>()

/** The step picture the canvas shows, for the document as it is saved and the step selected now. */
function viewedStep(documentId: string): StepView | undefined {
  const session = documentSession(usePipelineStore.getState(), documentId)
  if (!session) return undefined
  const ui = useUiStore.getState()
  return stepViewOf(
    ui.selectedSteps[documentId],
    session.confirmed.pipeline,
    ui.stepViews[documentId] ?? StepViewPart.Tool,
  )
}

function previewRequest(
  documentId: string,
  view: StepView | undefined,
): { documentId: string; beforeStepId?: string; throughStepId?: string } {
  const session = documentSession(usePipelineStore.getState(), documentId)
  if (view === undefined || !session) return { documentId }
  return {
    documentId,
    ...previewPictureRequest(session.confirmed.pipeline, view),
  }
}

/**
 * Asks the server for the picture the canvas shows and follows the Job: the
 * document as it is now, or the picture before the selected step when a tool
 * draws on it. The last good picture stays on screen while the new one is
 * made. A Job a newer request replaced ends cancelled and is ignored.
 */
export async function refreshPreview(
  documentId: string,
  signal: AbortSignal,
): Promise<void> {
  const store = usePipelineStore.getState()
  const before = store.previews[documentId]
  const view = viewedStep(documentId)
  store.setPreview(documentId, {
    ...before,
    pendingStepIds: before?.pendingStepIds ?? [],
    waitingLayerIds: before?.waitingLayerIds ?? [],
    outOfDateDepthIds: before?.outOfDateDepthIds ?? [],
    problems: before?.problems ?? [],
    status: PreviewStatus.Rendering,
    error: undefined,
  })
  try {
    const queued = await requestPreview({
      data: previewRequest(documentId, view),
    })
    const ended = await waitForJob(queued.id, signal)
    if (ended === undefined || ended.state === JobState.Cancelled) return
    const { result } = ended
    if (ended.state === JobState.Done && result?.kind === JobKind.Preview) {
      usePipelineStore.getState().setPreview(documentId, {
        status: PreviewStatus.Ready,
        key: result.key,
        size: { width: result.width, height: result.height },
        view,
        pendingStepIds: result.pendingStepIds,
        waitingLayerIds: result.waitingLayerIds,
        outOfDateDepthIds: result.outOfDateDepthIds,
        problems: result.problems,
      })
      return
    }
    failPreview(documentId, ended.error ?? PREVIEW_FAILED)
  } catch (error) {
    if (!signal.aborted)
      failPreview(documentId, errorMessage(error, PREVIEW_FAILED))
  }
}

function failPreview(documentId: string, error: string): void {
  const store = usePipelineStore.getState()
  const before = store.previews[documentId]
  store.setPreview(documentId, {
    ...before,
    pendingStepIds: before?.pendingStepIds ?? [],
    waitingLayerIds: before?.waitingLayerIds ?? [],
    outOfDateDepthIds: before?.outOfDateDepthIds ?? [],
    problems: before?.problems ?? [],
    status: PreviewStatus.Failed,
    error,
  })
}

/** What the server is asked for: what the engine leaves to it while one draws the canvas, or else a small picture after every step and before each step a tool draws on. */
function thumbnailRequest(
  documentId: string,
  ask: ServerThumbnailAsk | undefined,
): Parameters<typeof requestThumbnails>[0]['data'] {
  if (ask !== undefined) {
    return {
      documentId,
      stepIds: [...ask.stepIds],
      beforeStepIds: [...ask.beforeStepIds],
      tileStepIds: [...ask.tileStepIds],
    }
  }
  const session = documentSession(usePipelineStore.getState(), documentId)
  const beforeStepIds = session ? toolStepIds(session.confirmed.pipeline) : []
  return { documentId, beforeStepIds }
}

/**
 * Asks the server for small pictures and keeps them: those `ask` names while
 * a browser engine draws the canvas, with the pictures as tiles the engine
 * draws the rest on (decisions 12 and 36 of the browser preview to-do), or
 * else every step's. A step whose picture cannot be made is simply left
 * without one.
 */
export async function refreshThumbnails(
  documentId: string,
  ask: ServerThumbnailAsk | undefined,
  signal: AbortSignal,
): Promise<void> {
  try {
    const queued = await requestThumbnails({
      data: thumbnailRequest(documentId, ask),
    })
    const ended = await waitForJob(queued.id, signal)
    const result = ended?.result
    if (ended?.state !== JobState.Done || result?.kind !== JobKind.Thumbnail) {
      return
    }
    usePipelineStore.getState().setThumbnails(documentId, result.thumbnails)
    useBrowserPictureStore
      .getState()
      .setThumbnailTiles(documentId, result.tiles)
  } catch {
    if (signal.aborted) return
  }
}

/** Whether the server previews draw the canvas, so they say which AI steps wait (decision 13 of the browser preview to-do). */
function previewsByServer(): boolean {
  return renderEngine.status() === EngineStatus.Server
}

/** The next AI step to run: from the server's preview, or the browser's plan while an engine draws the canvas. */
async function nextStep(documentId: string): Promise<string | undefined> {
  if (!previewsByServer()) return nextPendingAiStep(documentId)
  return usePipelineStore.getState().previews[documentId]?.pendingStepIds[0]
}

/**
 * Runs the document's pending AI steps one after another, each once the
 * next one is known: the server's preview is renewed between them, or,
 * while an engine draws the canvas, the browser plans again from whether
 * each result exists. Runs on until done, failed or cancelled, whatever page
 * is showing.
 */
export async function runPendingAiSteps(documentId: string): Promise<void> {
  if (aiControllers.has(documentId)) return
  const controller = new AbortController()
  aiControllers.set(documentId, controller)
  try {
    for (;;) {
      const stepId = await nextStep(documentId)
      if (stepId === undefined) return
      const stopped = await runOneAiStep(documentId, stepId, controller.signal)
      if (stopped) return
      if (previewsByServer())
        await refreshPreview(documentId, controller.signal)
    }
  } finally {
    aiControllers.delete(documentId)
  }
}

/** Runs one step where the switches say; true when the run should not go on. */
async function runOneAiStep(
  documentId: string,
  stepId: string,
  signal: AbortSignal,
): Promise<boolean> {
  usePipelineStore.getState().setAiRun(documentId, {
    jobId: null,
    stepId,
    state: 'starting',
    progress: 0,
  })
  try {
    const tool = await pendingAiStepTool({ data: { documentId, stepId } })
    const ui = useUiStore.getState()
    if (runsInBrowser(tool.tool, ui.aiRunPlace, ui.aiToolRunChoices))
      return await runInBrowser(documentId, stepId, tool, signal)
    return await runOnServer(documentId, stepId, signal)
  } catch (error) {
    failRun(documentId, stepId, errorMessage(error, AI_FAILED))
    return true
  }
}

async function runOnServer(
  documentId: string,
  stepId: string,
  signal: AbortSignal,
): Promise<boolean> {
  const queued = await requestAiStep({ data: { documentId, stepId } })
  const ended = await followJob(queued.id, signal, (job) => {
    usePipelineStore.getState().setAiRun(documentId, {
      jobId: job.id,
      stepId,
      state: job.state,
      progress: job.progress,
    })
  })
  if (ended?.state === JobState.Done) return finishRun(documentId)
  if (ended?.state === JobState.Failed) {
    failRun(documentId, stepId, ended.error ?? AI_FAILED)
    return true
  }
  usePipelineStore.getState().setAiRun(documentId, undefined)
  return true
}

/** Works the step out in this browser on WebGPU (AI tools decision 38); a cancel stops it between pieces of work. */
async function runInBrowser(
  documentId: string,
  stepId: string,
  tool: AiWork,
  signal: AbortSignal,
): Promise<boolean> {
  if (!(await webGpuAvailable())) {
    failRun(documentId, stepId, NO_WEBGPU)
    return true
  }
  const controller = new AbortController()
  const stop = (): void => controller.abort()
  signal.addEventListener('abort', stop, { once: true })
  browserRuns.set(documentId, controller)
  const report =
    (state: AiRun['state']) =>
    (progress: number): void =>
      usePipelineStore
        .getState()
        .setAiRun(documentId, { jobId: null, stepId, state, progress })
  try {
    await runAiStepInBrowser(tool, {
      documentId,
      stepId,
      signal: controller.signal,
      onDownload: report('starting'),
      onWork: report(JobState.Running),
    })
  } catch (error) {
    if (controller.signal.aborted) {
      usePipelineStore.getState().setAiRun(documentId, undefined)
    } else {
      console.error('The AI step failed in this browser', error)
      failRun(documentId, stepId, AI_FAILED)
    }
    return true
  } finally {
    browserRuns.delete(documentId)
    signal.removeEventListener('abort', stop)
  }
  return finishRun(documentId)
}

function finishRun(documentId: string): false {
  usePipelineStore.getState().setAiRun(documentId, undefined)
  void useLibraryStore.getState().refreshResults()
  return false
}

function failRun(documentId: string, stepId: string, error: string): void {
  usePipelineStore.getState().setAiRun(documentId, {
    jobId: null,
    stepId,
    state: JobState.Failed,
    progress: 0,
    error,
  })
}

/** Asks the running AI step to stop: in this browser at once, on the server when it says it has. */
export async function cancelAiRun(documentId: string): Promise<void> {
  const browserRun = browserRuns.get(documentId)
  if (browserRun !== undefined) {
    browserRun.abort()
    return
  }
  const jobId = usePipelineStore.getState().aiRuns[documentId]?.jobId
  if (jobId === null || jobId === undefined) return
  try {
    await cancelJob({ data: { id: jobId } })
  } catch (error) {
    const run = usePipelineStore.getState().aiRuns[documentId]
    if (run) {
      usePipelineStore.getState().setAiRun(documentId, {
        ...run,
        error: errorMessage(error, 'The AI step could not be cancelled.'),
      })
    }
  }
}
