import { vi } from 'vitest'

import { EngineStatus } from '@/features/render-engine/engine-kind'
import { renderEngine } from '@/features/render-engine/use-render-engine'

/**
 * Has the server previews draw the canvas, as when no browser engine starts
 * (decision 13 of the browser preview to-do), for tests of parts that show
 * the server's preview. Call it before each test: resetting mocks undoes it.
 */
export function drawWithServerPreviews(): void {
  vi.spyOn(renderEngine, 'status').mockReturnValue(EngineStatus.Server)
}
