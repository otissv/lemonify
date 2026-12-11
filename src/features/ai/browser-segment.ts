import {
  BrowserModelError,
  cachedModelFile,
  loadRuntime,
} from '@/features/ai/browser-onnx'
import type { ModelProgress, OrtWeb } from '@/features/ai/browser-onnx'
import { promptFits } from '@/features/ai/click-prompt'
import type { ClickPrompt } from '@/features/ai/click-prompt'
import { segmentGreys, segmentInput, segmentPrompt } from '@/lib/ai/segment'
import type { SegmentMasks } from '@/lib/ai/segment'
import type { SegmentModel } from '@/lib/ai/segment-catalogue'
import type { PinnedFile } from '@/lib/models/pinned'

type Session = Awaited<ReturnType<OrtWeb['InferenceSession']['create']>>
type Tensor = InstanceType<OrtWeb['Tensor']>

/** How many encoded pictures this browser keeps: the one being clicked on and the one before. */
const KEPT_PICTURES = 2
const MASK_DIMENSIONS = 5
const OFF_THE_PICTURE = "A click or the box lies outside the layer's pixels."

interface Sessions {
  encoder: Session
  decoder: Session
}

const sessions = new Map<string, Promise<Sessions>>()
const pictures = new Map<string, Promise<Record<string, Tensor>>>()

function release(tensors: Record<string, Tensor>): void {
  for (const tensor of Object.values(tensors)) tensor.dispose()
}

/** Downloads the model's four files together, reporting how far by their bytes. */
async function modelFiles(
  model: SegmentModel,
  onDownload: ModelProgress,
): Promise<ArrayBuffer[]> {
  const files: PinnedFile[] = [
    model.encoder.graph,
    model.encoder.weights,
    model.decoder.graph,
    model.decoder.weights,
  ]
  const total = files.reduce((sum, file) => sum + file.bytes, 0)
  const done = files.map(() => 0)
  return Promise.all(
    files.map((file, index) =>
      cachedModelFile(
        { model: model.name, description: model.description, file },
        (fraction) => {
          done[index] = fraction * file.bytes
          onDownload(done.reduce((sum, bytes) => sum + bytes, 0) / total)
        },
      ),
    ),
  )
}

async function load(
  model: SegmentModel,
  onDownload: ModelProgress,
): Promise<Sessions> {
  const [ort, [encoderGraph, encoderWeights, decoderGraph, decoderWeights]] =
    await Promise.all([loadRuntime(), modelFiles(model, onDownload)])
  if (
    encoderGraph === undefined ||
    encoderWeights === undefined ||
    decoderGraph === undefined ||
    decoderWeights === undefined
  )
    throw new BrowserModelError(`${model.description} could not be downloaded.`)
  const create = (
    graph: ArrayBuffer,
    weights: ArrayBuffer,
    name: string,
  ): Promise<Session> =>
    ort.InferenceSession.create(new Uint8Array(graph), {
      executionProviders: ['webgpu'],
      graphOptimizationLevel: 'all',
      externalData: [{ path: name, data: new Uint8Array(weights) }],
    })
  const encoder = await create(
    encoderGraph,
    encoderWeights,
    model.encoder.weights.name,
  )
  try {
    return {
      encoder,
      decoder: await create(
        decoderGraph,
        decoderWeights,
        model.decoder.weights.name,
      ),
    }
  } catch (error) {
    await encoder.release()
    throw error
  }
}

function loaded(
  model: SegmentModel,
  onDownload: ModelProgress,
): Promise<Sessions> {
  const kept = sessions.get(model.name)
  if (kept !== undefined) {
    onDownload(1)
    return kept
  }
  const loading = load(model, onDownload)
  sessions.set(model.name, loading)
  loading.catch(() => sessions.delete(model.name))
  return loading
}

async function pictureKey(
  model: SegmentModel,
  pixels: Uint8ClampedArray,
  width: number,
  height: number,
): Promise<string> {
  const digest = new Uint8Array(
    await crypto.subtle.digest('SHA-256', new Uint8Array(pixels)),
  )
  let hex = `${model.name}:${width}x${height}:`
  for (const byte of digest) hex += byte.toString(16).padStart(2, '0')
  return hex
}

async function encode(
  ort: OrtWeb,
  model: SegmentModel,
  encoder: Session,
  pixels: Uint8ClampedArray,
  width: number,
  height: number,
): Promise<Record<string, Tensor>> {
  const { size } = model.input
  const input = new ort.Tensor(
    'float32',
    segmentInput(pixels, width, height, model.input),
    [1, 3, size, size],
  )
  try {
    const outputs = await encoder.run({ [model.encoder.input]: input })
    const kept: Record<string, Tensor> = {}
    for (const name of model.encoder.outputs) {
      const output = outputs[name]
      if (output === undefined)
        throw new BrowserModelError(`${model.description} gave no ${name}.`)
      kept[name] = output
    }
    return kept
  } finally {
    input.dispose()
  }
}

/** The picture's encoding, kept or made, marked as the most recently used; the oldest beyond those kept is freed. */
async function encoded(
  model: SegmentModel,
  encoder: Session,
  pixels: Uint8ClampedArray,
  width: number,
  height: number,
): Promise<Record<string, Tensor>> {
  const key = await pictureKey(model, pixels, width, height)
  const kept = pictures.get(key)
  if (kept !== undefined) {
    pictures.delete(key)
    pictures.set(key, kept)
    return kept
  }
  const encoding = loadRuntime().then((ort) =>
    encode(ort, model, encoder, pixels, width, height),
  )
  pictures.set(key, encoding)
  encoding.catch(() => pictures.delete(key))
  for (const [old, tensors] of pictures) {
    if (pictures.size <= KEPT_PICTURES) break
    pictures.delete(old)
    tensors.then(release, () => {})
  }
  return encoding
}

async function floats(
  tensor: Tensor | undefined,
  what: string,
): Promise<Float32Array> {
  const data = await tensor?.getData()
  if (!(data instanceof Float32Array))
    throw new BrowserModelError(`The model gave no ${what}.`)
  return data
}

async function decode(
  ort: OrtWeb,
  model: SegmentModel,
  decoder: Session,
  embedding: Record<string, Tensor>,
  prompt: ClickPrompt,
  width: number,
  height: number,
): Promise<SegmentMasks> {
  const asked = segmentPrompt(prompt, width, height, model.input.size)
  const names = model.decoder
  const feeds: Record<string, Tensor> = {
    [names.points]: new ort.Tensor('float32', asked.points, [
      1,
      1,
      asked.count,
      2,
    ]),
    [names.labels]: new ort.Tensor('int64', asked.labels, [1, 1, asked.count]),
    [names.boxes]: new ort.Tensor('float32', asked.box ?? new Float32Array(0), [
      1,
      asked.box === undefined ? 0 : 1,
      4,
    ]),
  }
  try {
    const outputs = await decoder.run({ ...embedding, ...feeds })
    try {
      const masks = outputs[names.masks]
      const dims = masks?.dims ?? []
      if (dims.length !== MASK_DIMENSIONS)
        throw new BrowserModelError(
          'The model gave masks of an unexpected shape.',
        )
      return {
        masks: await floats(masks, names.masks),
        scores: await floats(outputs[names.scores], names.scores),
        count: dims[2] ?? 0,
        height: dims[3] ?? 0,
        width: dims[4] ?? 0,
      }
    } finally {
      for (const output of Object.values(outputs)) output.dispose()
    }
  } finally {
    for (const feed of Object.values(feeds)) feed.dispose()
  }
}

/**
 * What the clicks select on an RGBA picture, worked out in this browser on
 * WebGPU with the same model and the same pixel work as the server's (AI
 * tools decisions 7, 12 and 13), as greys of the picture's size. The picture
 * is encoded the first time it is clicked on and kept for the clicks after.
 */
export async function browserSegment(
  model: SegmentModel,
  pixels: Uint8ClampedArray,
  width: number,
  height: number,
  prompt: ClickPrompt,
  onDownload: ModelProgress,
): Promise<Uint8Array> {
  if (!promptFits(prompt, width, height))
    throw new BrowserModelError(OFF_THE_PICTURE)
  const { encoder, decoder } = await loaded(model, onDownload)
  const ort = await loadRuntime()
  const embedding = await encoded(model, encoder, pixels, width, height)
  const masks = await decode(
    ort,
    model,
    decoder,
    embedding,
    prompt,
    width,
    height,
  )
  return segmentGreys(masks, pixels, width, height, model.input)
}

/** Frees the pictures encoded in this browser, as when Click to select closes. */
export async function forgetBrowserPictures(): Promise<void> {
  const kept = [...pictures.values()]
  pictures.clear()
  for (const settled of await Promise.allSettled(kept))
    if (settled.status === 'fulfilled') release(settled.value)
}

/** Frees the segmentation models loaded in this browser and the pictures they encoded, as when the page goes away. */
export async function releaseBrowserSegmentModels(): Promise<void> {
  await forgetBrowserPictures()
  const loading = [...sessions.values()]
  sessions.clear()
  for (const settled of await Promise.allSettled(loading))
    if (settled.status === 'fulfilled')
      await Promise.all([
        settled.value.encoder.release(),
        settled.value.decoder.release(),
      ])
}
