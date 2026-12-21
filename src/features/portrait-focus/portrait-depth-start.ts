import { NO_WEBGPU, runsInBrowser } from '@/features/ai/ai-run-place'
import { AiToolId } from '@/features/ai/ai-tools'
import { webGpuAvailable } from '@/features/ai/browser-onnx'
import {
  DepthRunPhase,
  PortraitDepthError,
  runPortraitDepth,
} from '@/features/portrait-focus/portrait-depth-run'
import type { DepthTargetIds } from '@/features/portrait-focus/portrait-depth-run'
import { errorMessage } from '@/lib/error-message'
import { usePortraitDepthStore } from '@/store/portrait-depth-store'
import { useUiStore } from '@/store/ui-store'

const FAILED = 'The depth could not be worked out.'

const controllers = new Map<string, AbortController>()

/** Whether the depth is worked out in this browser, from the switches kept here (decision 28 under decision 7); refused where WebGPU is missing. */
async function inThisBrowser(): Promise<boolean> {
  const { aiRunPlace, aiToolRunChoices } = useUiStore.getState()
  if (!runsInBrowser(AiToolId.PortraitFocus, aiRunPlace, aiToolRunChoices))
    return false
  if (!(await webGpuAvailable())) throw new Error(NO_WEBGPU)
  return true
}

/** A failure inside this browser's model says only that it failed. */
function problemOf(error: unknown, browser: boolean): string {
  if (browser && !(error instanceof PortraitDepthError)) return FAILED
  return errorMessage(error, FAILED)
}

/**
 * Works out a Portrait focus step's depth, for a new step and for Work out
 * again alike, on the server or in this browser as the switches say. Its
 * progress and why it failed are kept by step, so the step's row and options
 * show them wherever the work was started from. A run already going for the
 * step is stopped first.
 */
export async function startPortraitDepth(
  target: DepthTargetIds,
): Promise<void> {
  const { stepId, documentId } = target
  controllers.get(stepId)?.abort()
  const controller = new AbortController()
  controllers.set(stepId, controller)
  const store = usePortraitDepthStore.getState()
  store.setFailure(stepId, undefined)
  store.setRun(stepId, {
    documentId,
    phase: DepthRunPhase.Working,
    fraction: 0,
  })
  let browser = false
  try {
    browser = await inThisBrowser()
    await runPortraitDepth(
      target,
      { browser },
      controller.signal,
      (phase, fraction) => {
        if (controller.signal.aborted) return
        usePortraitDepthStore
          .getState()
          .setRun(stepId, { documentId, phase, fraction })
      },
    )
  } catch (error) {
    if (!controller.signal.aborted) {
      console.error('Working out the Portrait focus depth failed', error)
      usePortraitDepthStore
        .getState()
        .setFailure(stepId, problemOf(error, browser))
    }
  } finally {
    if (controllers.get(stepId) === controller) {
      controllers.delete(stepId)
      usePortraitDepthStore.getState().setRun(stepId, undefined)
    }
  }
}

/** Stops working out the step's depth. */
export function cancelPortraitDepth(stepId: string): void {
  controllers.get(stepId)?.abort()
}
