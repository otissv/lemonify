import {
  BrowserModelError,
  cachedModelFile,
  loadRuntime,
} from '@/features/ai/browser-onnx'
import type { ModelProgress, OrtWeb } from '@/features/ai/browser-onnx'
import { ImageTiles } from '@/lib/ai/image-tiles'
import type { ImageTile } from '@/lib/ai/image-tiles'
import type { PinnedFile } from '@/lib/models/pinned'

type Session = Awaited<ReturnType<OrtWeb['InferenceSession']['create']>>

const RGB = 3

/** What a model that restores a picture square by square needs to say: Denoise's and Deblur's (AI tools decisions 37 and 68). */
export interface TiledModel {
  name: string
  description: string
  file: PinnedFile
  /** The square the model takes, as RGB planes in 0 to 1. */
  input: { name: string; tile: number }
  /** The restored square, as RGB planes in 0 to 1. */
  output: { name: string }
}

const sessions = new Map<string, Promise<Session>>()

/** What a run reports and how it is stopped. */
export interface BrowserTiledRun {
  /** How far the model's download is. */
  onDownload: ModelProgress
  /** How many of the squares are done. */
  onWork: ModelProgress
  /** Stops the run between squares. */
  signal: AbortSignal
}

async function load(
  model: TiledModel,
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
  model: TiledModel,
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

async function restoredTile(
  ort: OrtWeb,
  model: TiledModel,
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
 * An RGBA picture restored in this browser on WebGPU by a model that works
 * square by square, with the same squares as the server (AI tools decisions
 * 37, 38, 68 and 69): Denoise's or Deblur's. Each model is loaded once and
 * kept; the result is RGBA with the picture's own transparency.
 */
export async function browserTiledModel(
  model: TiledModel,
  pixels: Uint8Array,
  width: number,
  height: number,
  run: BrowserTiledRun,
): Promise<Uint8Array> {
  const tiles = new ImageTiles(width, height, model.input.tile)
  const session = await loaded(model, run.onDownload)
  const ort = await loadRuntime()
  const squares: ImageTile[] = tiles.tiles()
  let done = 0
  for (const square of squares) {
    run.signal.throwIfAborted()
    const output = await restoredTile(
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

/** Frees the square-by-square models loaded in this browser, as when the page goes away. */
export async function releaseBrowserTiledModels(): Promise<void> {
  const loading = [...sessions.values()]
  sessions.clear()
  for (const settled of await Promise.allSettled(loading))
    if (settled.status === 'fulfilled') await settled.value.release()
}
