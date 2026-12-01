import { RenderEngineKind } from '@/features/render-engine/engine-kind'
import { RenderEngineError } from '@/features/render-engine/render-engine-errors'
import { RenderProgram } from '@/features/render-engine/programs'
import { PixelSourceKind } from '@/features/render-engine/renderer'
import type {
  PassDraw,
  PixelSource,
  Pixels,
  Renderer,
  RendererFactory,
  RendererTexture,
  TextureSize,
} from '@/features/render-engine/renderer'
import { BYTES_PER_PIXEL } from '@/features/render-engine/render-engine-limits'
import { checkTextureSize } from '@/features/render-engine/texture-size'
import { WebGl2Programs } from '@/features/render-engine/webgl2/webgl2-programs'

const FULL_TARGET_VERTICES = 3

interface GlTexture {
  texture: WebGLTexture
  framebuffer: WebGLFramebuffer | undefined
}

const CONTEXT_ATTRIBUTES: WebGLContextAttributes = {
  alpha: true,
  premultipliedAlpha: true,
  antialias: false,
  depth: false,
  stencil: false,
  preserveDrawingBuffer: false,
}

/**
 * The WebGL 2 engine, the fallback (decision 1): the same textures, passes
 * and read-back as WebGPU, through a framebuffer per texture. Pixels are
 * uploaded as they are, with no flip, premultiplying or colour conversion, so
 * the top row stays at row 0 and alpha stays straight.
 */
export class WebGl2Renderer implements Renderer {
  readonly kind = RenderEngineKind.WebGl2
  readonly maxTextureSize: number
  readonly #textures = new Map<number, GlTexture>()
  readonly #lostListeners = new Set<() => void>()
  readonly #programs: WebGl2Programs
  readonly #vertexArray: WebGLVertexArrayObject
  #nextId = 1
  #destroyed = false

  constructor(
    private readonly canvas: OffscreenCanvas,
    readonly context: WebGL2RenderingContext,
  ) {
    const gl = context
    this.maxTextureSize = gl.getParameter(gl.MAX_TEXTURE_SIZE)
    this.#programs = new WebGl2Programs(gl)
    this.#vertexArray = gl.createVertexArray()
    gl.bindVertexArray(this.#vertexArray)
    gl.pixelStorei(gl.UNPACK_ALIGNMENT, 1)
    gl.pixelStorei(gl.PACK_ALIGNMENT, 1)
    gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, false)
    gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, false)
    gl.pixelStorei(gl.UNPACK_COLORSPACE_CONVERSION_WEBGL, gl.NONE)
    gl.disable(gl.BLEND)
    canvas.addEventListener('webglcontextlost', this.#handleLost)
  }

  createTexture(size: TextureSize): RendererTexture {
    checkTextureSize(size, this.maxTextureSize)
    const gl = this.context
    const texture = gl.createTexture()
    gl.bindTexture(gl.TEXTURE_2D, texture)
    gl.texStorage2D(gl.TEXTURE_2D, 1, gl.RGBA8, size.width, size.height)
    for (const parameter of [gl.TEXTURE_MIN_FILTER, gl.TEXTURE_MAG_FILTER]) {
      gl.texParameteri(gl.TEXTURE_2D, parameter, gl.NEAREST)
    }
    for (const parameter of [gl.TEXTURE_WRAP_S, gl.TEXTURE_WRAP_T]) {
      gl.texParameteri(gl.TEXTURE_2D, parameter, gl.CLAMP_TO_EDGE)
    }
    const id = this.#nextId
    this.#nextId += 1
    this.#textures.set(id, { texture, framebuffer: undefined })
    return { id, width: size.width, height: size.height }
  }

  destroyTexture(texture: RendererTexture): void {
    const found = this.#textures.get(texture.id)
    if (found === undefined) return
    this.context.deleteTexture(found.texture)
    if (found.framebuffer !== undefined)
      this.context.deleteFramebuffer(found.framebuffer)
    this.#textures.delete(texture.id)
  }

  upload(texture: RendererTexture, source: PixelSource): void {
    const gl = this.context
    gl.bindTexture(gl.TEXTURE_2D, this.#texture(texture).texture)
    if (source.kind === PixelSourceKind.Pixels) {
      const { pixels } = source
      gl.texSubImage2D(
        gl.TEXTURE_2D,
        0,
        0,
        0,
        pixels.width,
        pixels.height,
        gl.RGBA,
        gl.UNSIGNED_BYTE,
        pixels.data,
      )
      return
    }
    gl.texSubImage2D(
      gl.TEXTURE_2D,
      0,
      0,
      0,
      gl.RGBA,
      gl.UNSIGNED_BYTE,
      source.bitmap,
    )
  }

  runPass(pass: PassDraw): void {
    this.#draw(pass, this.#framebuffer(pass.output), pass.output)
  }

  async readPixels(texture: RendererTexture): Promise<Pixels> {
    const gl = this.context
    const data = new Uint8Array(
      texture.width * texture.height * BYTES_PER_PIXEL,
    )
    gl.bindFramebuffer(gl.READ_FRAMEBUFFER, this.#framebuffer(texture))
    gl.readPixels(
      0,
      0,
      texture.width,
      texture.height,
      gl.RGBA,
      gl.UNSIGNED_BYTE,
      data,
    )
    gl.bindFramebuffer(gl.READ_FRAMEBUFFER, null)
    if (gl.isContextLost())
      throw new RenderEngineError('The WebGL 2 context was lost while reading.')
    return { width: texture.width, height: texture.height, data }
  }

  present(texture: RendererTexture): ImageBitmap {
    this.canvas.width = texture.width
    this.canvas.height = texture.height
    this.#draw(
      {
        program: RenderProgram.Present,
        inputs: [texture],
        uniforms: [],
        output: texture,
      },
      null,
      texture,
    )
    return this.canvas.transferToImageBitmap()
  }

  onLost(listener: () => void): () => void {
    this.#lostListeners.add(listener)
    return () => {
      this.#lostListeners.delete(listener)
    }
  }

  destroy(): void {
    if (this.#destroyed) return
    this.#destroyed = true
    this.#lostListeners.clear()
    this.canvas.removeEventListener('webglcontextlost', this.#handleLost)
    for (const id of [...this.#textures.keys()]) {
      this.destroyTexture({ id, width: 0, height: 0 })
    }
    this.#programs.deleteAll()
    this.context.deleteVertexArray(this.#vertexArray)
    this.context.getExtension('WEBGL_lose_context')?.loseContext()
  }

  readonly #handleLost = (): void => {
    if (this.#destroyed) return
    for (const listener of [...this.#lostListeners]) listener()
  }

  #texture(texture: RendererTexture): GlTexture {
    const found = this.#textures.get(texture.id)
    if (found === undefined) {
      throw new RenderEngineError(
        `Texture ${texture.id} is not in this WebGL 2 context.`,
      )
    }
    return found
  }

  #framebuffer(texture: RendererTexture): WebGLFramebuffer {
    const found = this.#texture(texture)
    if (found.framebuffer !== undefined) return found.framebuffer
    const gl = this.context
    const framebuffer = gl.createFramebuffer()
    gl.bindFramebuffer(gl.FRAMEBUFFER, framebuffer)
    gl.framebufferTexture2D(
      gl.FRAMEBUFFER,
      gl.COLOR_ATTACHMENT0,
      gl.TEXTURE_2D,
      found.texture,
      0,
    )
    gl.bindFramebuffer(gl.FRAMEBUFFER, null)
    found.framebuffer = framebuffer
    return framebuffer
  }

  #draw(
    pass: PassDraw,
    target: WebGLFramebuffer | null,
    size: TextureSize,
  ): void {
    const gl = this.context
    const program = this.#programs.get(pass.program)
    // biome-ignore lint/correctness/useHookAtTopLevel: WebGL's useProgram, not a React hook
    gl.useProgram(program)
    for (const [unit, input] of pass.inputs.entries()) {
      gl.activeTexture(gl.TEXTURE0 + unit)
      gl.bindTexture(gl.TEXTURE_2D, this.#texture(input).texture)
      gl.uniform1i(gl.getUniformLocation(program, `u_input${unit}`), unit)
    }
    if (pass.uniforms.length > 0) {
      gl.uniform1fv(
        gl.getUniformLocation(program, 'u_uniforms'),
        new Float32Array(pass.uniforms),
      )
    }
    gl.bindFramebuffer(gl.FRAMEBUFFER, target)
    gl.viewport(0, 0, size.width, size.height)
    gl.drawArrays(gl.TRIANGLES, 0, FULL_TARGET_VERTICES)
    gl.bindFramebuffer(gl.FRAMEBUFFER, null)
    for (const unit of pass.inputs.keys()) {
      gl.activeTexture(gl.TEXTURE0 + unit)
      gl.bindTexture(gl.TEXTURE_2D, null)
    }
  }
}

/** Makes the WebGL 2 engine where the browser gives a WebGL 2 context on an OffscreenCanvas; undefined otherwise. */
async function createWebGl2Renderer(): Promise<Renderer | undefined> {
  if (typeof OffscreenCanvas === 'undefined') return undefined
  const canvas = new OffscreenCanvas(1, 1)
  const context = canvas.getContext('webgl2', CONTEXT_ATTRIBUTES)
  if (context === null) return undefined
  return new WebGl2Renderer(canvas, context)
}

export const WEBGL2_FACTORY: RendererFactory = {
  kind: RenderEngineKind.WebGl2,
  create: createWebGl2Renderer,
}
