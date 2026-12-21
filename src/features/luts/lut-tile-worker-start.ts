import LutTileWorker from '@/features/luts/lut-tile-worker.ts?worker'
import type { LutTileWorkerLike } from '@/features/luts/lut-tile-client'

/** Starts the LUT picture worker, or gives undefined where the browser has no workers. */
export function startLutTileWorker(): LutTileWorkerLike | undefined {
  return typeof Worker === 'undefined' ? undefined : new LutTileWorker()
}
