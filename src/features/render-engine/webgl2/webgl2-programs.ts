import { RenderEngineError } from '@/features/render-engine/render-engine-errors'
import type { RenderProgram } from '@/features/render-engine/programs'
import {
  WEBGL2_FRAGMENT_SHADERS,
  WEBGL2_VERTEX_SHADERS,
} from '@/features/render-engine/webgl2/webgl2-shaders'

function compile(
  gl: WebGL2RenderingContext,
  type: GLenum,
  source: string,
): WebGLShader {
  const shader = gl.createShader(type)
  if (shader === null)
    throw new RenderEngineError('WebGL 2 could not make a shader.')
  gl.shaderSource(shader, source)
  gl.compileShader(shader)
  if (
    gl.getShaderParameter(shader, gl.COMPILE_STATUS) !== true &&
    !gl.isContextLost()
  ) {
    const log = gl.getShaderInfoLog(shader) ?? ''
    gl.deleteShader(shader)
    throw new RenderEngineError(`A WebGL 2 shader did not compile: ${log}`)
  }
  return shader
}

function link(
  gl: WebGL2RenderingContext,
  program: RenderProgram,
): WebGLProgram {
  const vertex = compile(gl, gl.VERTEX_SHADER, WEBGL2_VERTEX_SHADERS[program])
  const fragment = compile(
    gl,
    gl.FRAGMENT_SHADER,
    WEBGL2_FRAGMENT_SHADERS[program],
  )
  const linked = gl.createProgram()
  gl.attachShader(linked, vertex)
  gl.attachShader(linked, fragment)
  gl.linkProgram(linked)
  gl.deleteShader(vertex)
  gl.deleteShader(fragment)
  if (
    gl.getProgramParameter(linked, gl.LINK_STATUS) !== true &&
    !gl.isContextLost()
  ) {
    const log = gl.getProgramInfoLog(linked) ?? ''
    gl.deleteProgram(linked)
    throw new RenderEngineError(
      `The WebGL 2 ${program} program did not link: ${log}`,
    )
  }
  return linked
}

/** The compiled programs of one context, made the first time each is used. */
export class WebGl2Programs {
  readonly #programs = new Map<RenderProgram, WebGLProgram>()

  constructor(private readonly gl: WebGL2RenderingContext) {}

  get(program: RenderProgram): WebGLProgram {
    const cached = this.#programs.get(program)
    if (cached !== undefined) return cached
    const linked = link(this.gl, program)
    this.#programs.set(program, linked)
    return linked
  }

  deleteAll(): void {
    for (const program of this.#programs.values())
      this.gl.deleteProgram(program)
    this.#programs.clear()
  }
}
