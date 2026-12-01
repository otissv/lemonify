import { RenderEngineKind } from '@/features/render-engine/engine-kind'
import { BYTES_PER_PIXEL } from '@/features/render-engine/render-engine-limits'
import { RenderEngineError } from '@/features/render-engine/render-engine-errors'
import {
  PROGRAM_LAYOUTS,
  RenderProgram,
} from '@/features/render-engine/programs'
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
import { checkTextureSize } from '@/features/render-engine/texture-size'
import { WEBGPU_SHADERS } from '@/features/render-engine/webgpu/webgpu-shaders'

const TEXTURE_FORMAT: GPUTextureFormat = 'rgba8unorm'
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

  createTexture(size: TextureSize): RendererTexture {
    checkTextureSize(size, this.maxTextureSize)
    const texture = this.device.createTexture({
      size: [size.width, size.height],
      format: TEXTURE_FORMAT,
      usage: textureUsage(),
    })
    const id = this.#nextId
    this.#nextId += 1
    this.#textures.set(id, texture)
    return { id, width: size.width, height: size.height }
  }

  destroyTexture(texture: RendererTexture): void {
    this.#textures.get(texture.id)?.destroy()
    this.#textures.delete(texture.id)
  }

  upload(texture: RendererTexture, source: PixelSource): void {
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
      pass.program,
      pass.inputs,
      pass.uniforms,
      this.#texture(pass.output).createView(),
      TEXTURE_FORMAT,
    )
  }

  async readPixels(texture: RendererTexture): Promise<Pixels> {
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

  present(texture: RendererTexture): ImageBitmap {
    this.canvas.width = texture.width
    this.canvas.height = texture.height
    const target = this.context.getCurrentTexture().createView()
    this.#draw(RenderProgram.Present, [texture], [], target, this.#canvasFormat)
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

  #pipeline(
    program: RenderProgram,
    format: GPUTextureFormat,
  ): GPURenderPipeline {
    const id = `${program}:${format}`
    const cached = this.#pipelines.get(id)
    if (cached !== undefined) return cached
    const module = this.device.createShaderModule({
      code: WEBGPU_SHADERS[program],
    })
    const pipeline = this.device.createRenderPipeline({
      layout: 'auto',
      vertex: { module, entryPoint: 'vertexMain' },
      fragment: { module, entryPoint: 'fragmentMain', targets: [{ format }] },
      primitive: { topology: 'triangle-list' },
    })
    this.#pipelines.set(id, pipeline)
    return pipeline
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

  #draw(
    program: RenderProgram,
    inputs: ReadonlyArray<RendererTexture>,
    uniforms: ReadonlyArray<number>,
    target: GPUTextureView,
    format: GPUTextureFormat,
  ): void {
    const pipeline = this.#pipeline(program, format)
    const entries: GPUBindGroupEntry[] = inputs.map((input, binding) => ({
      binding,
      resource: this.#texture(input).createView(),
    }))
    const uniformBuffer =
      PROGRAM_LAYOUTS[program].uniforms > 0
        ? this.#uniformBuffer(uniforms)
        : undefined
    if (uniformBuffer !== undefined) {
      entries.push({
        binding: inputs.length,
        resource: { buffer: uniformBuffer },
      })
    }
    try {
      const encoder = this.device.createCommandEncoder()
      const pass = encoder.beginRenderPass({
        colorAttachments: [
          {
            view: target,
            loadOp: 'clear',
            storeOp: 'store',
            clearValue: [0, 0, 0, 0],
          },
        ],
      })
      pass.setPipeline(pipeline)
      if (entries.length > 0) {
        pass.setBindGroup(
          0,
          this.device.createBindGroup({
            layout: pipeline.getBindGroupLayout(0),
            entries,
          }),
        )
      }
      pass.draw(3)
      pass.end()
      this.device.queue.submit([encoder.finish()])
    } finally {
      uniformBuffer?.destroy()
    }
  }
}

/** Makes the WebGPU engine where the browser has an adapter and gives a device; undefined otherwise. */
async function createWebGpuRenderer(): Promise<Renderer | undefined> {
  if (typeof navigator === 'undefined' || navigator.gpu === undefined)
    return undefined
  if (typeof OffscreenCanvas === 'undefined') return undefined
  const adapter = await navigator.gpu.requestAdapter()
  if (adapter === null) return undefined
  const device = await adapter.requestDevice()
  const canvas = new OffscreenCanvas(1, 1)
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
