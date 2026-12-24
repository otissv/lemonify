import type { QueryClient } from '@tanstack/react-query'

import { NO_WEBGPU, runsInBrowser } from '@/features/ai/ai-run-place'
import type { AiWork } from '@/features/ai/ai-tools'
import { pendingAiStepTool } from '@/features/ai/browser-ai-step-client'
import { runAiStepInBrowser } from '@/features/ai/browser-ai-step-run'
import { webGpuAvailable } from '@/features/ai/browser-onnx'
import {
  heldPreview,
  previewMadeAgain,
} from '@/features/documents/document-picture-queries'
import type { AiRun } from '@/features/documents/document-render'
import { nextPendingAiStep } from '@/features/documents/pending-ai-steps'
import { madeResultsChanged } from '@/features/documents/server-pictures'
import { followJob } from '@/features/jobs/follow-job'
import { cancelJob } from '@/features/jobs/jobs-client'
import { requestAiStep } from '@/features/render/renders-client'
import { EngineStatus } from '@/features/render-engine/engine-kind'
import { renderEngine } from '@/features/render-engine/use-render-engine'
import { errorMessage } from '@/lib/error-message'
import { JobState } from '@/server/jobs/job-types'
import { usePipelineStore } from '@/store/pipeline-store'
import { useUiStore } from '@/store/ui-store'

const AI_FAILED = 'The AI step could not be run.'

const aiControllers = new Map<string, AbortController>()
const browserRuns = new Map<string, AbortController>()

/** Whether the server previews draw the canvas, so they say which AI steps wait (decision 13 of the browser preview to-do). */
function previewsByServer(): boolean {
  return renderEngine.status() === EngineStatus.Server
}

/** The next AI step to run: from the server's preview, or the browser's plan while an engine draws the canvas. */
async function nextStep(
  client: QueryClient,
  documentId: string,
): Promise<string | undefined> {
  if (!previewsByServer()) return nextPendingAiStep(client, documentId)
  return heldPreview(client, documentId)?.pendingStepIds[0]
}

/**
 * Runs the document's pending AI steps one after another, each once the
 * next one is known: the server's preview is renewed between them, or,
 * while an engine draws the canvas, the browser plans again from whether
 * each result exists. Runs on until done, failed or cancelled, whatever page
 * is showing.
 */
export async function runPendingAiSteps(
  client: QueryClient,
  documentId: string,
): Promise<void> {
  if (aiControllers.has(documentId)) return
  const controller = new AbortController()
  aiControllers.set(documentId, controller)
  try {
    for (;;) {
      const stepId = await nextStep(client, documentId)
      if (stepId === undefined) return
      const stopped = await runOneAiStep(documentId, stepId, controller.signal)
      if (stopped) return
      madeResultsChanged(client)
      if (!previewsByServer()) continue
      if ((await previewMadeAgain(client, documentId)) === undefined) return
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
    const tool = await pendingAiStepTool({ documentId, stepId })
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
  const queued = await requestAiStep({ documentId, stepId })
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
    await cancelJob(jobId)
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
