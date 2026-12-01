import type { RendererFactory } from '@/features/render-engine/renderer'
import { WEBGL2_FACTORY } from '@/features/render-engine/webgl2/webgl2-renderer'
import { WEBGPU_FACTORY } from '@/features/render-engine/webgpu/webgpu-renderer'

/** The engines the editor tries, in order: WebGPU, the main one, then WebGL 2 (decision 1). */
export const ENGINE_FACTORIES: ReadonlyArray<RendererFactory> = [
  WEBGPU_FACTORY,
  WEBGL2_FACTORY,
]
