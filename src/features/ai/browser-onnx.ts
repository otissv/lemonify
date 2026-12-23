import wasmUrl from 'onnxruntime-web/ort-wasm-simd-threaded.asyncify.wasm?url'

import { faceCover, findFaces, yunetFinder } from '@/lib/ai/face-selection'
import { matteFromOutput, modelInput, modelSize } from '@/lib/ai/matte'
import type { PlaneSize } from '@/lib/ai/matte'
import type { FaceModel, MatteModel, OnnxModel } from '@/lib/ai/onnx-catalogue'
import type { PinnedFile } from '@/lib/models/pinned'
import { WEBGPU_MAX_SPLIT_OUTPUTS, narrowWideSplits } from '@/lib/ai/onnx-graph'

/** The browser cache the model files are kept in after their first download (AI tools decision 7). */
export const MODEL_CACHE = 'lemonify-models'

/** The most one Cache Storage entry holds; Chromium refuses entries of about 256 MB, so a larger model is kept in parts. */
export const MODEL_CACHE_PART_BYTES = 64 * 1024 * 1024

export type OrtWeb = typeof import('onnxruntime-web/webgpu')
type Session = Awaited<ReturnType<OrtWeb['InferenceSession']['create']>>

/** A model download that failed or did not match its pinned fingerprint. */
export class BrowserModelError extends Error {
  constructor(message: string, options?: ErrorOptions) {
    super(message, options)
    this.name = 'BrowserModelError'
  }
}

/** Where this browser gets a model's file: from this site, which serves the server's copy checked against its pinned fingerprint (AI tools decision 11). */
export function browserModelAddress(model: string, file: string): string {
  return `/api/v1/ai-models/${encodeURIComponent(model)}/${encodeURIComponent(file)}`
}

/** Where one part of a model's file is kept in this browser's cache. */
export function modelCachePartAddress(
  model: string,
  file: string,
  part: number,
): string {
  return `${browserModelAddress(model, file)}?part=${part}`
}

/** One file of a model, as this browser fetches and keeps it. */
export interface BrowserModelFile {
  /** The model's name in its catalogue. */
  model: string
  /** The model's name as people read it, for messages. */
  description: string
  file: PinnedFile
}

/** How far a step of the work is, from 0 to 1. */
export type ModelProgress = (fraction: number) => void

let runtime: Promise<OrtWeb> | undefined
const sessions = new Map<string, Promise<Session>>()

/** Whether this browser can run the AI tools: it has WebGPU and an adapter. */
export async function webGpuAvailable(): Promise<boolean> {
  if (typeof navigator === 'undefined' || navigator.gpu === undefined)
    return false
  try {
    return (await navigator.gpu.requestAdapter()) !== null
  } catch {
    return false
  }
}

async function sha256Hex(bytes: ArrayBuffer): Promise<string> {
  const digest = new Uint8Array(await crypto.subtle.digest('SHA-256', bytes))
  let hex = ''
  for (const byte of digest) hex += byte.toString(16).padStart(2, '0')
  return hex
}

async function readWithProgress(
  response: Response,
  bytes: number,
  onProgress: ModelProgress,
): Promise<ArrayBuffer> {
  const reader = response.body?.getReader()
  if (reader === undefined) return response.arrayBuffer()
  const data = new Uint8Array(bytes)
  let received = 0
  for (;;) {
    const { done, value } = await reader.read()
    if (done) break
    if (received + value.byteLength > bytes)
      throw new BrowserModelError(
        'The model download is larger than it should be.',
      )
    data.set(value, received)
    received += value.byteLength
    onProgress(received / bytes)
  }
  return data.buffer.slice(0, received)
}

function partAddresses(model: string, file: PinnedFile): string[] {
  const count = Math.max(1, Math.ceil(file.bytes / MODEL_CACHE_PART_BYTES))
  const addresses: string[] = []
  for (let part = 0; part < count; part++)
    addresses.push(modelCachePartAddress(model, file.name, part))
  return addresses
}

async function keptFile(
  cache: Cache,
  addresses: string[],
  bytes: number,
): Promise<ArrayBuffer | undefined> {
  const data = new Uint8Array(bytes)
  let offset = 0
  for (const address of addresses) {
    const part = await cache.match(address)
    if (part === undefined) return undefined
    const piece = new Uint8Array(await part.arrayBuffer())
    if (offset + piece.byteLength > bytes) return undefined
    data.set(piece, offset)
    offset += piece.byteLength
  }
  return offset === bytes ? data.buffer : undefined
}

async function forget(cache: Cache, addresses: string[]): Promise<void> {
  for (const address of addresses) await cache.delete(address)
}

async function keep(
  cache: Cache,
  addresses: string[],
  data: ArrayBuffer,
  description: string,
): Promise<void> {
  try {
    for (const [part, address] of addresses.entries()) {
      const start = part * MODEL_CACHE_PART_BYTES
      const piece = data.slice(start, start + MODEL_CACHE_PART_BYTES)
      await cache.put(address, new Response(piece))
    }
  } catch (error) {
    await forget(cache, addresses)
    throw new BrowserModelError(
      `${description} could not be kept in this browser's storage.`,
      { cause: error },
    )
  }
}

/**
 * The model file, from this browser's cache, or downloaded from this site
 * the first time and kept (decisions 7 and 11). Either way it is checked
 * against its pinned SHA-256 fingerprint, and a cached copy that does not
 * match is thrown away and downloaded again. It is kept in parts of at
 * most {@link MODEL_CACHE_PART_BYTES}, since a browser limits one entry.
 */
export async function cachedModelFile(
  { model: name, description, file }: BrowserModelFile,
  onProgress: ModelProgress,
): Promise<ArrayBuffer> {
  const model = { description }
  const { sha256, bytes } = file
  const url = browserModelAddress(name, file.name)
  const addresses = partAddresses(name, file)
  const cache = await caches.open(MODEL_CACHE)
  const kept = await keptFile(cache, addresses, bytes)
  if (kept !== undefined && (await sha256Hex(kept)) === sha256) {
    onProgress(1)
    return kept
  }
  await forget(cache, addresses)
  let response: Response
  try {
    response = await fetch(url)
  } catch (error) {
    throw new BrowserModelError(
      `${model.description} could not be downloaded.`,
      {
        cause: error,
      },
    )
  }
  if (!response.ok)
    throw new BrowserModelError(
      `${model.description} could not be downloaded (the server answered ${response.status}).`,
    )
  const data = await readWithProgress(response, bytes, onProgress)
  if ((await sha256Hex(data)) !== sha256)
    throw new BrowserModelError(
      `The downloaded ${model.description} does not match its fingerprint, so it was not used.`,
    )
  await keep(cache, addresses, data, model.description)
  return data
}

/** ONNX Runtime Web on WebGPU, loaded once, for every model this browser runs. */
export function loadRuntime(): Promise<OrtWeb> {
  runtime ??= import('onnxruntime-web/webgpu').then((ort) => {
    ort.env.wasm.wasmPaths = { wasm: wasmUrl }
    ort.env.wasm.numThreads = 1
    ort.env.logLevel = 'error'
    return ort
  })
  return runtime
}

async function session(
  model: OnnxModel,
  onDownload: ModelProgress,
): Promise<Session> {
  const loaded = sessions.get(model.name)
  if (loaded !== undefined) return loaded
  const loading = (async () => {
    const [ort, file] = await Promise.all([
      loadRuntime(),
      cachedModelFile(
        { model: model.name, description: model.description, file: model.file },
        onDownload,
      ),
    ])
    const graph = narrowWideSplits(
      new Uint8Array(file),
      WEBGPU_MAX_SPLIT_OUTPUTS,
    )
    return ort.InferenceSession.create(graph, {
      executionProviders: ['webgpu'],
      graphOptimizationLevel: 'all',
    })
  })()
  sessions.set(model.name, loading)
  loading.catch(() => sessions.delete(model.name))
  return loading
}

type Outputs = Readonly<Record<string, Float32Array>>

/** Runs a loaded model on one input tensor at `size`, giving every output as float32, each freed once read. */
async function runModel(
  model: OnnxModel,
  loaded: Session,
  input: Float32Array,
  size: PlaneSize,
): Promise<Outputs> {
  const ort = await loadRuntime()
  const tensor = new ort.Tensor('float32', input, [
    1,
    3,
    size.height,
    size.width,
  ])
  try {
    const outputs = await loaded.run({ [model.input.name]: tensor })
    const planes: Record<string, Float32Array> = {}
    for (const [name, output] of Object.entries(outputs)) {
      try {
        const data = await output.getData()
        if (!(data instanceof Float32Array))
          throw new BrowserModelError(
            `${model.description} gave its ${name} output of the wrong kind.`,
          )
        planes[name] = data
      } finally {
        output.dispose()
      }
    }
    return planes
  } finally {
    tensor.dispose()
  }
}

async function matte(
  model: MatteModel,
  loaded: Session,
  pixels: Uint8ClampedArray,
  width: number,
  height: number,
): Promise<Uint8Array> {
  const outputs = await runModel(
    model,
    loaded,
    modelInput(pixels, width, height, model),
    modelSize(model, width, height),
  )
  const plane = outputs[model.output.name]
  if (plane === undefined)
    throw new BrowserModelError(`${model.description} gave no matte.`)
  return matteFromOutput(plane, model, pixels, width, height)
}

/** The faces, found on the whole picture and on tiles of it, each covered by a soft ellipse (AI tools decisions 51 and 53). */
async function faces(
  model: FaceModel,
  loaded: Session,
  pixels: Uint8ClampedArray,
  width: number,
  height: number,
): Promise<Uint8Array> {
  const { size } = model.input
  const finder = yunetFinder(size, (input) =>
    runModel(model, loaded, input, { width: size, height: size }),
  )
  const found = await findFaces(pixels, width, height, finder)
  return faceCover(found, pixels, width, height)
}

/**
 * The plane an ONNX mask tool gives for an RGBA picture, worked out in this
 * browser on WebGPU with the same model and the same pixel work as the
 * server's (decision 4), as greys of the picture's size: a matte or depth,
 * or the faces (decision 54).
 */
export async function browserMatte(
  model: OnnxModel,
  pixels: Uint8ClampedArray,
  width: number,
  height: number,
  onDownload: ModelProgress,
): Promise<Uint8Array> {
  const loaded = await session(model, onDownload)
  return model.kind === 'matte'
    ? matte(model, loaded, pixels, width, height)
    : faces(model, loaded, pixels, width, height)
}

/** Frees the models loaded in this browser, as when the page goes away. */
export async function releaseBrowserModels(): Promise<void> {
  const loading = [...sessions.values()]
  sessions.clear()
  for (const settled of await Promise.allSettled(loading))
    if (settled.status === 'fulfilled') await settled.value.release()
}
