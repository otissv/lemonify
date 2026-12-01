import { useEffect, useSyncExternalStore } from 'react'

import { EngineStatus } from '@/features/render-engine/engine-kind'
import {
  createRenderEngineClient,
  createRenderWorker,
} from '@/features/render-engine/render-engine-client'
import { createRenderEngineSession } from '@/features/render-engine/render-engine-session'

/** This tab's browser engine. */
export const renderEngine = createRenderEngineSession((report) =>
  createRenderEngineClient({
    createWorker: createRenderWorker,
    onStatus: report,
  }),
)

function serverSnapshot(): EngineStatus {
  return EngineStatus.Starting
}

/** Whether a browser engine draws the canvas, rather than the server previews, or neither yet. */
export function drawsInBrowser(status: EngineStatus): boolean {
  return status === EngineStatus.WebGpu || status === EngineStatus.WebGl2
}

/** What draws the canvas, for parts that show the picture without keeping the engine running themselves. */
export function useEngineStatus(): EngineStatus {
  return useSyncExternalStore(
    renderEngine.subscribe,
    renderEngine.status,
    serverSnapshot,
  )
}

/**
 * Keeps the tab's browser engine running while the calling editor is open,
 * and gives what draws the canvas: WebGPU, WebGL 2, or the server previews
 * when neither starts (decisions 1 and 13).
 */
export function useRenderEngine(): EngineStatus {
  useEffect(() => renderEngine.acquire(), [])
  return useSyncExternalStore(
    renderEngine.subscribe,
    renderEngine.status,
    serverSnapshot,
  )
}
