import { afterEach, describe, expect, it } from 'vitest'

import { RenderProgram } from '@/features/render-engine/programs'
import type { Renderer } from '@/features/render-engine/renderer'
import {
  enginesUnderTest,
  startRenderer,
} from '@/features/render-engine/testing/browser/engines-under-test'
import {
  WEBGL2_FRAGMENT_SHADERS,
  WEBGL2_VERTEX_SHADERS,
} from '@/features/render-engine/webgl2/webgl2-shaders'
import { WebGl2Renderer } from '@/features/render-engine/webgl2/webgl2-renderer'
import { WEBGPU_SHADERS } from '@/features/render-engine/webgpu/webgpu-shaders'
import { WebGpuRenderer } from '@/features/render-engine/webgpu/webgpu-renderer'

let renderers: Renderer[] = []

afterEach(() => {
  for (const renderer of renderers) renderer.destroy()
  renderers = []
})

const PROGRAMS = Object.values(RenderProgram)

async function webGpuProblems(renderer: WebGpuRenderer): Promise<string[]> {
  const problems: string[] = []
  for (const program of PROGRAMS) {
    const module = renderer.device.createShaderModule({
      code: WEBGPU_SHADERS[program],
    })
    const info = await module.getCompilationInfo()
    for (const message of info.messages) {
      if (message.type === 'error') {
        problems.push(
          `${program} ${message.lineNum}:${message.linePos} ${message.message}`,
        )
      }
    }
  }
  return problems
}

function webGl2Problems(renderer: WebGl2Renderer): string[] {
  const gl = renderer.context
  const problems: string[] = []
  for (const program of PROGRAMS) {
    const linked = gl.createProgram()
    for (const [type, source] of [
      [gl.VERTEX_SHADER, WEBGL2_VERTEX_SHADERS[program]],
      [gl.FRAGMENT_SHADER, WEBGL2_FRAGMENT_SHADERS[program]],
    ] as const) {
      const shader = gl.createShader(type)
      if (shader === null) throw new Error('No shader.')
      gl.shaderSource(shader, source)
      gl.compileShader(shader)
      if (gl.getShaderParameter(shader, gl.COMPILE_STATUS) !== true) {
        problems.push(`${program} ${gl.getShaderInfoLog(shader) ?? ''}`)
      }
      gl.attachShader(linked, shader)
      gl.deleteShader(shader)
    }
    gl.linkProgram(linked)
    if (gl.getProgramParameter(linked, gl.LINK_STATUS) !== true) {
      problems.push(`${program} ${gl.getProgramInfoLog(linked) ?? ''}`)
    }
    gl.deleteProgram(linked)
  }
  return problems
}

/** Every program's shader compiles on every engine, so one used only by a rare stroke cannot fail first on someone's screen. */
describe.each(enginesUnderTest())('the shaders of $kind', (engine) => {
  it('compile and link for every program', async () => {
    const renderer = await startRenderer(engine)
    renderers.push(renderer)
    const problems =
      renderer instanceof WebGpuRenderer
        ? await webGpuProblems(renderer)
        : renderer instanceof WebGl2Renderer
          ? webGl2Problems(renderer)
          : ['Not an engine this test knows.']
    expect(problems).toEqual([])
  })
})
