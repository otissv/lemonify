import {
  BrowserModelError,
  cachedModelFile,
  loadRuntime,
} from '@/features/ai/browser-onnx'
import type { ModelProgress, OrtWeb } from '@/features/ai/browser-onnx'
import { DenoiseTiles } from '@/lib/ai/denoise'
import type { DenoiseTile } from '@/lib/ai/denoise'
import type { DenoiseModel } from '@/lib/ai/denoise-catalogue'

type Session = Awaited<ReturnType<OrtWeb['InferenceSession']['create']>>

const RGB = 3

const sessions = new Map<string, Promise<Session>>()

/** What a run reports and how it is stopped. */
export interface BrowserDenoiseRun {
  /** How far the model's download is. */
  onDownload: ModelProgress
  /** How many of the squares are done. */
  onWork: ModelProgress
  /** Stops the run between squares. */
  signal: AbortSignal
}

async function load(
  model: DenoiseModel,
  onDownload: ModelProgress,
): Promise<Session> {
  const [ort, file] = await Promise.all([
    loadRuntime(),
    cachedModelFile(
      { model: model.name, description: model.description, file: model.file },
      onDownload,
    ),
  ])
  return ort.InferenceSession.create(new Uint8Array(file), {
    executionProviders: ['webgpu'],
    graphOptimizationLevel: 'all',
  })
}

function loaded(
  model: DenoiseModel,
  onDownload: ModelProgress,
): Promise<Session> {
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

async function denoisedTile(
  ort: OrtWeb,
  model: DenoiseModel,
  session: Session,
  input: Float32Array,
): Promise<Float32Array> {
  const { tile } = model.input
  const feed = new ort.Tensor('float32', input, [1, RGB, tile, tile])
  try {
    const outputs = await session.run({ [model.input.name]: feed })
    try {
      const data = await outputs[model.output.name]?.getData()
      if (!(data instanceof Float32Array))
        throw new BrowserModelError(
          `${model.description} gave no ${model.output.name} picture.`,
        )
      return data.slice()
    } finally {
      for (const output of Object.values(outputs)) output.dispose()
    }
  } finally {
    feed.dispose()
  }
}

/**
 * An RGBA picture denoised in this browser on WebGPU with the same model and
 * the same squares as the server (AI tools decisions 37 and 38), as RGBA
 * with the picture's own transparency.
 */
export async function browserDenoise(
  model: DenoiseModel,
  pixels: Uint8Array,
  width: number,
  height: number,
  run: BrowserDenoiseRun,
): Promise<Uint8Array> {
  const tiles = new DenoiseTiles(width, height, model.input.tile)
  const session = await loaded(model, run.onDownload)
  const ort = await loadRuntime()
  const squares: DenoiseTile[] = tiles.tiles()
  let done = 0
  for (const square of squares) {
    run.signal.throwIfAborted()
    const output = await denoisedTile(
      ort,
      model,
      session,
      tiles.input(pixels, square),
    )
    tiles.add(square, output)
    done += 1
    run.onWork(done / squares.length)
  }
  run.signal.throwIfAborted()
  return tiles.result(pixels)
}

/** Frees the denoising models loaded in this browser, as when the page goes away. */
export async function releaseBrowserDenoiseModels(): Promise<void> {
  const loading = [...sessions.values()]
  sessions.clear()
  for (const settled of await Promise.allSettled(loading))
    if (settled.status === 'fulfilled') await settled.value.release()
}
