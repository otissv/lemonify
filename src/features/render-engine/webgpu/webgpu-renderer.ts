import { RenderEngineKind } from '@/features/render-engine/engine-kind'
import { BYTES_PER_PIXEL } from '@/features/render-engine/render-engine-limits'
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
import {
  fitShownCanvas,
  presentInBatches,
} from '@/features/render-engine/present-canvas'
import { checkTextureSize } from '@/features/render-engine/texture-size'
import { WEBGPU_SHADERS } from '@/features/render-engine/webgpu/webgpu-shaders'

const GPU_FORMATS: Readonly<Record<TextureFormat, GPUTextureFormat>> = {
  [TextureFormat.Rgba8]: 'rgba8unorm',
  [TextureFormat.Rgba32Float]: 'rgba32float',
}
/** Two triangles: the quad a program drawn per instance draws for each. */
const QUAD_VERTICES = 6
const FULL_TARGET_VERTICES = 3

/** Premultiplied colour over what the target holds. */
const OVER_BLEND: GPUBlendState = {
  color: { srcFactor: 'one', dstFactor: 'one-minus-src-alpha' },
  alpha: { srcFactor: 'one', dstFactor: 'one-minus-src-alpha' },
}
/** WebGPU copies rows to a buffer at multiples of 256 bytes. */
const ROW_ALIGNMENT = 256
const FLOAT_BYTES = 4
/** Uniform buffers are bound in multiples of 16 bytes. */
const UNIFORM_ALIGNMENT = 16

/** Read when a texture is made, since browsers without WebGPU have no GPUTextureUsage to read when this module loads. */
function textureUsage(): GPUTextureUsageFlags {
  return (
    GPUTextureUsage.TEXTURE_BINDING |
    GPUTextureUsage.RENDER_ATTACHMENT |
    GPUTextureUsage.COPY_SRC |
    GPUTextureUsage.COPY_DST
  )
}

/** The vertex format of an instance of so many floats. */
function instanceFormat(floats: number): GPUVertexFormat {
  switch (floats) {
    case 1:
      return 'float32'
    case 2:
      return 'float32x2'
    case 3:
      return 'float32x3'
    case 4:
      return 'float32x4'
    default:
      throw new RenderEngineError(
        `An instance of ${floats} numbers is not drawn.`,
      )
  }
}

function pipelineId(
  program: RenderProgram,
  format: GPUTextureFormat,
  blend: PassBlend,
): string {
  return `${program}:${format}:${blend}`
}

function alignedRow(width: number): number {
  return Math.ceil((width * BYTES_PER_PIXEL) / ROW_ALIGNMENT) * ROW_ALIGNMENT
}

/** The rows of a mapped read-back buffer without the padding at the end of each. */
function unpadRows(
  padded: Uint8Array,
  size: TextureSize,
  rowBytes: number,
): Uint8Array<ArrayBuffer> {
  const tight = size.width * BYTES_PER_PIXEL
  const data = new Uint8Array(tight * size.height)
  for (let row = 0; row < size.height; row += 1) {
    data.set(
      padded.subarray(row * rowBytes, row * rowBytes + tight),
      row * tight,
    )
  }
  return data
}

/**
 * The WebGPU engine, the main one (decision 1): textures, one render pass
 * per program and read-back through a mapped buffer. It draws on its own
 * OffscreenCanvas, so it runs in the render worker, and a present hands the
 * canvas over as a frame.
 */
export class WebGpuRenderer implements Renderer {
  readonly kind = RenderEngineKind.WebGpu
  readonly maxTextureSize: number
  readonly #textures = new Map<number, GPUTexture>()
  readonly #pipelines = new Map<string, GPURenderPipeline>()
  readonly #lostListeners = new Set<() => void>()
  readonly #canvasFormat: GPUTextureFormat
  /** The passes and copies asked for since the last submit, sent to the GPU together. */
  #encoder: GPUCommandEncoder | undefined
  /** Uniform buffers of the passes not yet submitted, freed once they are. */
  readonly #pendingBuffers: GPUBuffer[] = []
  #nextId = 1
  #destroyed = false

  constructor(
    readonly device: GPUDevice,
    private readonly canvas: OffscreenCanvas,
    private readonly context: GPUCanvasContext,
    canvasFormat: GPUTextureFormat,
  ) {
    this.maxTextureSize = device.limits.maxTextureDimension2D
    this.#canvasFormat = canvasFormat
    context.configure({
      device,
      format: canvasFormat,
      alphaMode: 'premultiplied',
    })
    void device.lost.then(() => {
      if (this.#destroyed) return
      for (const listener of [...this.#lostListeners]) listener()
    })
  }

  createTexture(
    size: TextureSize,
    format: TextureFormat = TextureFormat.Rgba8,
  ): RendererTexture {
    checkTextureSize(size, this.maxTextureSize)
    const texture = this.device.createTexture({
      size: [size.width, size.height],
      format: GPU_FORMATS[format],
      usage: textureUsage(),
    })
    const id = this.#nextId
    this.#nextId += 1
    this.#textures.set(id, texture)
    return { id, width: size.width, height: size.height, format }
  }

  destroyTexture(texture: RendererTexture): void {
    const found = this.#textures.get(texture.id)
    if (found === undefined) return
    this.#submit()
    found.destroy()
    this.#textures.delete(texture.id)
  }

  upload(texture: RendererTexture, source: PixelSource): void {
    checkEightBit(texture, 'uploaded')
    this.#submit()
    const destination = this.#texture(texture)
    if (source.kind === PixelSourceKind.Pixels) {
      const { pixels } = source
      this.device.queue.writeTexture(
        { texture: destination },
        pixels.data,
        {
          bytesPerRow: pixels.width * BYTES_PER_PIXEL,
          rowsPerImage: pixels.height,
        },
        [pixels.width, pixels.height],
      )
      return
    }
    this.device.queue.copyExternalImageToTexture(
      { source: source.bitmap },
      { texture: destination, premultipliedAlpha: false },
      [source.bitmap.width, source.bitmap.height],
    )
  }

  runPass(pass: PassDraw): void {
    this.#draw(
      pass,
      this.#texture(pass.output).createView(),
      GPU_FORMATS[pass.output.format],
    )
  }

  copyRegion(
    from: RendererTexture,
    region: TextureRegion,
    to: RendererTexture,
    at: { left: number; top: number },
  ): void {
    checkSameFormat(from, to)
    this.#commands().copyTextureToTexture(
      { texture: this.#texture(from), origin: [region.left, region.top] },
      { texture: this.#texture(to), origin: [at.left, at.top] },
      [region.width, region.height],
    )
  }

  async readPixels(texture: RendererTexture): Promise<Pixels> {
    checkEightBit(texture, 'read back')
    this.#submit()
    const rowBytes = alignedRow(texture.width)
    const buffer = this.device.createBuffer({
      size: rowBytes * texture.height,
      usage: GPUBufferUsage.COPY_DST | GPUBufferUsage.MAP_READ,
    })
    try {
      const encoder = this.device.createCommandEncoder()
      encoder.copyTextureToBuffer(
        { texture: this.#texture(texture) },
        { buffer, bytesPerRow: rowBytes, rowsPerImage: texture.height },
        [texture.width, texture.height],
      )
      this.device.queue.submit([encoder.finish()])
      await buffer.mapAsync(GPUMapMode.READ)
      const padded = new Uint8Array(buffer.getMappedRange())
      const data = unpadRows(padded, texture, rowBytes)
      buffer.unmap()
      return { width: texture.width, height: texture.height, data }
    } finally {
      buffer.destroy()
    }
  }

  /** Each batch is drawn at the canvas's top left corner. */
  present(textures: ReadonlyArray<RendererTexture>): Promise<ImageBitmap[]> {
    return presentInBatches(
      this.canvas,
      textures,
      this.maxTextureSize,
      (batch) => {
        const target = this.context.getCurrentTexture().createView()
        const canvas = { width: this.canvas.width, height: this.canvas.height }
        for (const place of batch.places) {
          const texture = textures[place.index]
          if (texture === undefined) continue
          this.#presentAt({ texture, ...place }, target, canvas)
        }
        this.#submit()
      },
      () => 0,
    )
  }

  /** The canvas is cleared first, since a present before it in the same task drew on the same texture. */
  show(size: TextureSize, pictures: ReadonlyArray<ShownPicture>): TextureSize {
    const canvas = fitShownCanvas(this.canvas, size, this.maxTextureSize)
    const target = this.context.getCurrentTexture().createView()
    this.#commands()
      .beginRenderPass({
        colorAttachments: [
          {
            view: target,
            loadOp: 'clear',
            storeOp: 'store',
            clearValue: [0, 0, 0, 0],
          },
        ],
      })
      .end()
    for (const picture of pictures) this.#presentAt(picture, target, canvas)
    this.#submit()
    return canvas
  }

  /** Draws a picture on the canvas at its place from the top left corner, keeping what the rest of the canvas holds. */
  #presentAt(
    { texture, left, top }: ShownPicture,
    target: GPUTextureView,
    canvas: TextureSize,
  ): void {
    this.#draw(
      {
        program: RenderProgram.Present,
        inputs: [texture],
        uniforms: [left, top],
        output: texture,
        region: { left, top, width: texture.width, height: texture.height },
      },
      target,
      this.#canvasFormat,
      canvas,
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
    this.#encoder = undefined
    for (const buffer of this.#pendingBuffers.splice(0)) buffer.destroy()
    for (const texture of this.#textures.values()) texture.destroy()
    this.#textures.clear()
    this.#pipelines.clear()
    this.context.unconfigure()
    this.device.destroy()
  }

  #texture(texture: RendererTexture): GPUTexture {
    const found = this.#textures.get(texture.id)
    if (found === undefined) {
      throw new RenderEngineError(
        `Texture ${texture.id} is not on this WebGPU device.`,
      )
    }
    return found
  }

  /** What makes the pipeline that draws a program into a target of a format, with a blend. */
  #pipelineOf(
    program: RenderProgram,
    format: GPUTextureFormat,
    blend: PassBlend,
  ): GPURenderPipelineDescriptor {
    const module = this.device.createShaderModule({
      code: WEBGPU_SHADERS[program],
    })
    const target: GPUColorTargetState =
      blend === PassBlend.Over ? { format, blend: OVER_BLEND } : { format }
    const perInstance = PROGRAM_LAYOUTS[program].instance
    const buffers: GPUVertexBufferLayout[] =
      perInstance === undefined
        ? []
        : [
            {
              arrayStride: perInstance * FLOAT_BYTES,
              stepMode: 'instance',
              attributes: [
                {
                  shaderLocation: 0,
                  offset: 0,
                  format: instanceFormat(perInstance),
                },
              ],
            },
          ]
    return {
      layout: 'auto',
      vertex: { module, entryPoint: 'vertexMain', buffers },
      fragment: { module, entryPoint: 'fragmentMain', targets: [target] },
      primitive: { topology: 'triangle-list' },
    }
  }

  #pipeline(
    program: RenderProgram,
    format: GPUTextureFormat,
    blend: PassBlend,
  ): GPURenderPipeline {
    const id = pipelineId(program, format, blend)
    const cached = this.#pipelines.get(id)
    if (cached !== undefined) return cached
    const pipeline = this.device.createRenderPipeline(
      this.#pipelineOf(program, format, blend),
    )
    this.#pipelines.set(id, pipeline)
    return pipeline
  }

  /**
   * The pipeline is made off the worker's thread, for the target and blend
   * the program's layout says it is drawn with. One that cannot be made is
   * left to the pass that needs it, which makes it again and says why it
   * failed; so is one a pass asked for before this one was ready.
   */
  prepare(program: RenderProgram): void {
    const layout = PROGRAM_LAYOUTS[program]
    const format =
      program === RenderProgram.Present
        ? this.#canvasFormat
        : GPU_FORMATS[
            layout.float === true
              ? TextureFormat.Rgba32Float
              : TextureFormat.Rgba8
          ]
    const blend = layout.over === true ? PassBlend.Over : PassBlend.Replace
    const id = pipelineId(program, format, blend)
    if (this.#pipelines.has(id)) return
    this.device
      .createRenderPipelineAsync(this.#pipelineOf(program, format, blend))
      .then(
        (pipeline) => {
          if (!this.#destroyed && !this.#pipelines.has(id))
            this.#pipelines.set(id, pipeline)
        },
        () => undefined,
      )
  }

  /** The encoder the next commands go in. */
  #commands(): GPUCommandEncoder {
    this.#encoder ??= this.device.createCommandEncoder()
    return this.#encoder
  }

  /** Sends what was asked for so far to the GPU, then frees its uniform buffers. */
  #submit(): void {
    const encoder = this.#encoder
    if (encoder === undefined) return
    this.#encoder = undefined
    this.device.queue.submit([encoder.finish()])
    for (const buffer of this.#pendingBuffers.splice(0)) buffer.destroy()
  }

  #uniformBuffer(uniforms: ReadonlyArray<number>): GPUBuffer {
    const size =
      Math.ceil((uniforms.length * FLOAT_BYTES) / UNIFORM_ALIGNMENT) *
      UNIFORM_ALIGNMENT
    const buffer = this.device.createBuffer({
      size,
      usage: GPUBufferUsage.UNIFORM | GPUBufferUsage.COPY_DST,
    })
    this.device.queue.writeBuffer(buffer, 0, new Float32Array(uniforms))
    return buffer
  }

  /** A buffer of the pass's instances, freed once the pass is submitted. */
  #instanceBuffer(instances: Float32Array<ArrayBuffer>): GPUBuffer {
    const buffer = this.device.createBuffer({
      size: Math.max(FLOAT_BYTES, instances.byteLength),
      usage: GPUBufferUsage.VERTEX | GPUBufferUsage.COPY_DST,
    })
    this.device.queue.writeBuffer(buffer, 0, instances)
    this.#pendingBuffers.push(buffer)
    return buffer
  }

  /** Draws a pass on `target`, over all of it, or over `viewport` from its top left corner when the target is bigger than the picture, as the canvas can be. */
  #draw(
    pass: PassDraw,
    target: GPUTextureView,
    format: GPUTextureFormat,
    viewport?: TextureSize,
  ): void {
    const instances = passInstances(pass)
    const blend = pass.blend ?? PassBlend.Replace
    const pipeline = this.#pipeline(pass.program, format, blend)
    const entries: GPUBindGroupEntry[] = pass.inputs.map((input, binding) => ({
      binding,
      resource: this.#texture(input).createView(),
    }))
    if (PROGRAM_LAYOUTS[pass.program].uniforms > 0) {
      const buffer = this.#uniformBuffer(pass.uniforms)
      this.#pendingBuffers.push(buffer)
      entries.push({ binding: pass.inputs.length, resource: { buffer } })
    }
    const keeps = pass.region !== undefined || blend !== PassBlend.Replace
    const encoder = this.#commands()
    const render = encoder.beginRenderPass({
      colorAttachments: [
        {
          view: target,
          loadOp: keeps ? 'load' : 'clear',
          storeOp: 'store',
          clearValue: [0, 0, 0, 0],
        },
      ],
    })
    render.setPipeline(pipeline)
    if (viewport !== undefined) {
      render.setViewport(0, 0, viewport.width, viewport.height, 0, 1)
    }
    if (entries.length > 0) {
      render.setBindGroup(
        0,
        this.device.createBindGroup({
          layout: pipeline.getBindGroupLayout(0),
          entries,
        }),
      )
    }
    if (pass.region !== undefined) {
      const { left, top, width, height } = pass.region
      render.setScissorRect(left, top, width, height)
    }
    if (instances === undefined || pass.instances === undefined) {
      render.draw(FULL_TARGET_VERTICES)
    } else if (instances > 0) {
      render.setVertexBuffer(0, this.#instanceBuffer(pass.instances))
      render.draw(QUAD_VERTICES, instances)
    }
    render.end()
  }
}

/** Makes the WebGPU engine where the browser has an adapter and gives a device, on the page's canvas when it has one; undefined otherwise. */
async function createWebGpuRenderer(
  source?: CanvasSource,
): Promise<Renderer | undefined> {
  if (typeof navigator === 'undefined' || navigator.gpu === undefined)
    return undefined
  if (typeof OffscreenCanvas === 'undefined') return undefined
  const adapter = await navigator.gpu.requestAdapter()
  if (adapter === null) return undefined
  const device = await adapter.requestDevice()
  const canvas = (await source?.()) ?? new OffscreenCanvas(1, 1)
  const context = canvas.getContext('webgpu')
  if (context === null) {
    device.destroy()
    return undefined
  }
  return new WebGpuRenderer(
    device,
    canvas,
    context,
    navigator.gpu.getPreferredCanvasFormat(),
  )
}

export const WEBGPU_FACTORY: RendererFactory = {
  kind: RenderEngineKind.WebGpu,
  create: createWebGpuRenderer,
}
