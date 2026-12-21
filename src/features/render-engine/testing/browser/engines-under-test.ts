import { server } from 'vitest/browser'

import { RenderEngineKind } from '@/features/render-engine/engine-kind'
import type {
  Renderer,
  RendererFactory,
} from '@/features/render-engine/renderer'
import { WEBGL2_FACTORY } from '@/features/render-engine/webgl2/webgl2-renderer'
import { WebGl2Renderer } from '@/features/render-engine/webgl2/webgl2-renderer'
import { WEBGPU_FACTORY } from '@/features/render-engine/webgpu/webgpu-renderer'
import { WebGpuRenderer } from '@/features/render-engine/webgpu/webgpu-renderer'

export interface EngineUnderTest {
  kind: RenderEngineKind
  factory: RendererFactory
}

/**
 * The engines each test browser must run (decision 15): Chromium runs both,
 * with WebGPU switched on, and Firefox runs WebGL 2. An engine listed here
 * that does not start fails the test rather than skipping it.
 */
const ENGINES_BY_BROWSER: Readonly<
  Record<string, ReadonlyArray<EngineUnderTest>>
> = {
  chromium: [
    { kind: RenderEngineKind.WebGpu, factory: WEBGPU_FACTORY },
    { kind: RenderEngineKind.WebGl2, factory: WEBGL2_FACTORY },
  ],
  firefox: [{ kind: RenderEngineKind.WebGl2, factory: WEBGL2_FACTORY }],
}

export function enginesUnderTest(): ReadonlyArray<EngineUnderTest> {
  const engines = ENGINES_BY_BROWSER[server.browser]
  if (engines === undefined) {
    throw new Error(`No engines are listed for ${server.browser}.`)
  }
  return engines
}

/** The engine the editor must pick in this browser: the first it runs. */
export function expectedEngine(): RenderEngineKind {
  const [first] = enginesUnderTest()
  if (first === undefined) throw new Error('No engine to expect.')
  return first.kind
}

/** Starts the engine, on `canvas` when one is given, as on a canvas of the page. */
export async function startRenderer(
  engine: EngineUnderTest,
  canvas?: OffscreenCanvas,
): Promise<Renderer> {
  const renderer = await engine.factory.create(
    canvas === undefined ? undefined : async () => canvas,
  )
  if (renderer === undefined) {
    throw new Error(`${engine.kind} did not start in ${server.browser}.`)
  }
  return renderer
}

/** Loses the renderer's device or context the way a driver reset does, without telling the renderer it was meant. */
export function loseDevice(renderer: Renderer): void {
  if (renderer instanceof WebGpuRenderer) {
    renderer.device.destroy()
    return
  }
  if (renderer instanceof WebGl2Renderer) {
    const extension = renderer.context.getExtension('WEBGL_lose_context')
    if (extension === null) throw new Error('WEBGL_lose_context is missing.')
    extension.loseContext()
    return
  }
  throw new Error('Not a renderer this test knows how to lose.')
}

export async function waitFor(
  condition: () => boolean,
  timeoutMs = 5000,
): Promise<void> {
  const started = performance.now()
  while (!condition()) {
    if (performance.now() - started > timeoutMs) {
      throw new Error('Timed out waiting.')
    }
    await new Promise((resolve) => setTimeout(resolve, 10))
  }
}
