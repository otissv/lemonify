import {
  BrowserModelError,
  cachedModelFile,
  loadRuntime,
} from '@/features/ai/browser-onnx'
import type { ModelProgress, OrtWeb } from '@/features/ai/browser-onnx'
import { colourisedPicture, colouriseInput } from '@/lib/ai/colourise'
import type { ColouriseModel } from '@/lib/ai/colourise-catalogue'

type Session = Awaited<ReturnType<OrtWeb['InferenceSession']['create']>>

const RGB = 3

const sessions = new Map<string, Promise<Session>>()

/** What a run reports and how it is stopped. */
export interface BrowserColouriseRun {
  /** How far the model's download is. */
  onDownload: ModelProgress
  /** Whether the picture is done. */
  onWork: ModelProgress
  /** Stops the run before or after the model. */
  signal: AbortSignal
}

async function load(
  model: ColouriseModel,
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
  model: ColouriseModel,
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

async function colourOf(
  ort: OrtWeb,
  model: ColouriseModel,
  session: Session,
  input: Float32Array,
): Promise<Float32Array> {
  const { size } = model.input
  const feed = new ort.Tensor('float32', input, [1, RGB, size, size])
  try {
    const outputs = await session.run({ [model.input.name]: feed })
    try {
      const data = await outputs[model.output.name]?.getData()
      if (!(data instanceof Float32Array))
        throw new BrowserModelError(
          `${model.description} gave no ${model.output.name} colour.`,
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
 * An RGBA picture colourised in this browser on WebGPU with the same model
 * and the same pixel work as the server (AI tools decisions 62 and 63): the
 * model's colour at full Strength, with the picture's own lightness and
 * transparency.
 */
export async function browserColourise(
  model: ColouriseModel,
  pixels: Uint8Array,
  width: number,
  height: number,
  run: BrowserColouriseRun,
): Promise<Uint8Array> {
  const { size } = model.input
  const input = colouriseInput(pixels, width, height, size)
  const session = await loaded(model, run.onDownload)
  const ort = await loadRuntime()
  run.signal.throwIfAborted()
  const colour = await colourOf(ort, model, session, input)
  run.signal.throwIfAborted()
  const result = colourisedPicture(pixels, width, height, colour, size)
  run.onWork(1)
  return result
}

/** Frees the colourising models loaded in this browser, as when the page goes away. */
export async function releaseBrowserColouriseModels(): Promise<void> {
  const loading = [...sessions.values()]
  sessions.clear()
  for (const settled of await Promise.allSettled(loading))
    if (settled.status === 'fulfilled') await settled.value.release()
}
