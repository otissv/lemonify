import { RenderEngineKind } from '@/features/render-engine/engine-kind'
import { RenderEngineError } from '@/features/render-engine/render-engine-errors'
import {
  PROGRAM_LAYOUTS,
  RenderProgram,
} from '@/features/render-engine/programs'
import {
  checkEightBit,
  checkSameFormat,
  PassBlend,
  passInstances,
  PixelSourceKind,
  TextureFormat,
} from '@/features/render-engine/renderer'
import type {
  CanvasSource,
  PassDraw,
  PixelSource,
  Pixels,
  Renderer,
  RendererFactory,
  RendererTexture,
  ShownPicture,
  TextureRegion,
  TextureSize,
} from '@/features/render-engine/renderer'
import { BYTES_PER_PIXEL } from '@/features/render-engine/render-engine-limits'
import {
  fitShownCanvas,
  presentInBatches,
} from '@/features/render-engine/present-canvas'
import { checkTextureSize } from '@/features/render-engine/texture-size'
import { WebGl2Programs } from '@/features/render-engine/webgl2/webgl2-programs'

const FULL_TARGET_VERTICES = 3
/** Two triangles: the quad a program drawn per instance draws for each. */
const QUAD_VERTICES = 6
const FLOAT_BYTES = 4
/** Where a program drawn per instance reads each instance's numbers. */
const INSTANCE_ATTRIBUTE = 0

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
  /** Whether the GPU draws into float textures (EXT_color_buffer_float), which strokes keep their colour in. */
  readonly #drawsFloats: boolean
  #nextId = 1
  #destroyed = false

  constructor(
    private readonly canvas: OffscreenCanvas,
    readonly context: WebGL2RenderingContext,
  ) {
    const gl = context
    this.maxTextureSize = gl.getParameter(gl.MAX_TEXTURE_SIZE)
    this.#programs = new WebGl2Programs(gl)
    this.#drawsFloats = gl.getExtension('EXT_color_buffer_float') !== null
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

  createTexture(
    size: TextureSize,
    format: TextureFormat = TextureFormat.Rgba8,
  ): RendererTexture {
    checkTextureSize(size, this.maxTextureSize)
    if (format === TextureFormat.Rgba32Float && !this.#drawsFloats) {
      throw new RenderEngineError(
        'This GPU cannot draw into float textures (EXT_color_buffer_float), which strokes and LUT recipes need.',
      )
    }
    const gl = this.context
    const texture = gl.createTexture()
    gl.bindTexture(gl.TEXTURE_2D, texture)
    const storage = format === TextureFormat.Rgba8 ? gl.RGBA8 : gl.RGBA32F
    gl.texStorage2D(gl.TEXTURE_2D, 1, storage, size.width, size.height)
    for (const parameter of [gl.TEXTURE_MIN_FILTER, gl.TEXTURE_MAG_FILTER]) {
      gl.texParameteri(gl.TEXTURE_2D, parameter, gl.NEAREST)
    }
    for (const parameter of [gl.TEXTURE_WRAP_S, gl.TEXTURE_WRAP_T]) {
      gl.texParameteri(gl.TEXTURE_2D, parameter, gl.CLAMP_TO_EDGE)
    }
    const id = this.#nextId
    this.#nextId += 1
    this.#textures.set(id, { texture, framebuffer: undefined })
    return { id, width: size.width, height: size.height, format }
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
    checkEightBit(texture, 'uploaded')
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

  prepare(program: RenderProgram): void {
    this.#programs.get(program)
  }

  copyRegion(
    from: RendererTexture,
    region: TextureRegion,
    to: RendererTexture,
    at: { left: number; top: number },
  ): void {
    checkSameFormat(from, to)
    const gl = this.context
    const source = this.#framebuffer(from)
    const target = this.#framebuffer(to)
    gl.bindFramebuffer(gl.READ_FRAMEBUFFER, source)
    gl.bindFramebuffer(gl.DRAW_FRAMEBUFFER, target)
    gl.blitFramebuffer(
      region.left,
      region.top,
      region.left + region.width,
      region.top + region.height,
      at.left,
      at.top,
      at.left + region.width,
      at.top + region.height,
      gl.COLOR_BUFFER_BIT,
      gl.NEAREST,
    )
    gl.bindFramebuffer(gl.READ_FRAMEBUFFER, null)
    gl.bindFramebuffer(gl.DRAW_FRAMEBUFFER, null)
  }

  async readPixels(texture: RendererTexture): Promise<Pixels> {
    checkEightBit(texture, 'read back')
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

  /** Each batch is drawn at the canvas framebuffer's bottom left, where its row 0 is, which is the canvas's left edge, as far down as the canvas is taller than the batch. */
  present(textures: ReadonlyArray<RendererTexture>): Promise<ImageBitmap[]> {
    return presentInBatches(
      this.canvas,
      textures,
      this.maxTextureSize,
      (batch) => {
        for (const place of batch.places) {
          const texture = textures[place.index]
          if (texture !== undefined)
            this.#presentAt(texture, place.left, place.top, batch.height)
        }
      },
      (batch) => this.canvas.height - batch.height,
    )
  }

  /** The canvas framebuffer's top row is its last, so a surface's top left corner is as far up it as the canvas is high. */
  show(size: TextureSize, pictures: ReadonlyArray<ShownPicture>): TextureSize {
    const canvas = fitShownCanvas(this.canvas, size, this.maxTextureSize)
    const gl = this.context
    gl.bindFramebuffer(gl.FRAMEBUFFER, null)
    gl.clearColor(0, 0, 0, 0)
    gl.clear(gl.COLOR_BUFFER_BIT)
    for (const { texture, left, top } of pictures) {
      this.#presentAt(texture, left, top, canvas.height)
    }
    return canvas
  }

  /** Draws a picture on the canvas, `left` and `top` pixels from the top left corner of an area whose bottom is the canvas framebuffer's first row and which is `height` high. */
  #presentAt(
    texture: RendererTexture,
    left: number,
    top: number,
    height: number,
  ): void {
    const bottom = height - top - texture.height
    this.#draw(
      {
        program: RenderProgram.Present,
        inputs: [texture],
        uniforms: [left, bottom],
        output: texture,
        region: {
          left,
          top: bottom,
          width: texture.width,
          height: texture.height,
        },
      },
      null,
      { width: this.canvas.width, height: this.canvas.height },
    )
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
      this.destroyTexture({
        id,
        width: 0,
        height: 0,
        format: TextureFormat.Rgba8,
      })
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

  /** Draws a quad per instance, each reading its numbers from a buffer made for the draw. */
  #drawInstances(
    program: RenderProgram,
    instances: Float32Array<ArrayBuffer>,
    count: number,
  ): void {
    const gl = this.context
    const perInstance = PROGRAM_LAYOUTS[program].instance ?? 0
    const buffer = gl.createBuffer()
    gl.bindBuffer(gl.ARRAY_BUFFER, buffer)
    gl.bufferData(gl.ARRAY_BUFFER, instances, gl.STREAM_DRAW)
    gl.enableVertexAttribArray(INSTANCE_ATTRIBUTE)
    gl.vertexAttribPointer(
      INSTANCE_ATTRIBUTE,
      perInstance,
      gl.FLOAT,
      false,
      perInstance * FLOAT_BYTES,
      0,
    )
    gl.vertexAttribDivisor(INSTANCE_ATTRIBUTE, 1)
    gl.drawArraysInstanced(gl.TRIANGLES, 0, QUAD_VERTICES, count)
    gl.vertexAttribDivisor(INSTANCE_ATTRIBUTE, 0)
    gl.disableVertexAttribArray(INSTANCE_ATTRIBUTE)
    gl.bindBuffer(gl.ARRAY_BUFFER, null)
    gl.deleteBuffer(buffer)
  }

  #draw(
    pass: PassDraw,
    target: WebGLFramebuffer | null,
    size: TextureSize,
  ): void {
    const gl = this.context
    const instances = passInstances(pass)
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
    if (pass.region !== undefined) {
      const { left, top, width, height } = pass.region
      gl.enable(gl.SCISSOR_TEST)
      gl.scissor(left, top, width, height)
    }
    if (pass.blend === PassBlend.Over) {
      gl.enable(gl.BLEND)
      gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA)
    }
    if (instances === undefined || pass.instances === undefined) {
      gl.drawArrays(gl.TRIANGLES, 0, FULL_TARGET_VERTICES)
    } else if (instances > 0) {
      this.#drawInstances(pass.program, pass.instances, instances)
    }
    gl.disable(gl.SCISSOR_TEST)
    gl.disable(gl.BLEND)
    gl.bindFramebuffer(gl.FRAMEBUFFER, null)
    for (const unit of pass.inputs.keys()) {
      gl.activeTexture(gl.TEXTURE0 + unit)
      gl.bindTexture(gl.TEXTURE_2D, null)
    }
  }
}

/** Makes the WebGL 2 engine where the browser gives a WebGL 2 context on an OffscreenCanvas, the page's when it has one; undefined otherwise. */
async function createWebGl2Renderer(
  source?: CanvasSource,
): Promise<Renderer | undefined> {
  if (typeof OffscreenCanvas === 'undefined') return undefined
  const canvas = (await source?.()) ?? new OffscreenCanvas(1, 1)
  const context = canvas.getContext('webgl2', CONTEXT_ATTRIBUTES)
  if (context === null) return undefined
  return new WebGl2Renderer(canvas, context)
}

export const WEBGL2_FACTORY: RendererFactory = {
  kind: RenderEngineKind.WebGl2,
  create: createWebGl2Renderer,
}
