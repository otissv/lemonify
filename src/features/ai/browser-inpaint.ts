import {
  BrowserModelError,
  cachedModelFile,
  loadRuntime,
} from '@/features/ai/browser-onnx'
import type { ModelProgress, OrtWeb } from '@/features/ai/browser-onnx'
import { NOTHING_TO_REMOVE } from '@/features/ai/object-area'
import {
  areaBounds,
  inpaintCrop,
  inpaintFill,
  inpaintTensors,
} from '@/lib/ai/inpaint'
import type { InpaintFill } from '@/lib/ai/inpaint'
import type { InpaintModel } from '@/lib/ai/inpaint-catalogue'

type Session = Awaited<ReturnType<OrtWeb['InferenceSession']['create']>>

const sessions = new Map<string, Promise<Session>>()

async function load(
  model: InpaintModel,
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
  model: InpaintModel,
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

async function filled(
  ort: OrtWeb,
  model: InpaintModel,
  session: Session,
  image: Float32Array,
  mask: Float32Array,
): Promise<Float32Array> {
  const { size } = model.input
  const feeds = {
    [model.input.image]: new ort.Tensor('float32', image, [1, 3, size, size]),
    [model.input.mask]: new ort.Tensor('float32', mask, [1, 1, size, size]),
  }
  try {
    const outputs = await session.run(feeds)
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
    for (const feed of Object.values(feeds)) feed.dispose()
  }
}

/**
 * What Object removal fills on an RGBA picture, worked out in this browser on
 * WebGPU with the same model and the same pixel work as the server's (AI
 * tools decisions 16, 17 and 20): one crop around the area, as RGBA opaque
 * only where the area is, and where that crop lies in the picture.
 */
export async function browserInpaint(
  model: InpaintModel,
  pixels: Uint8ClampedArray,
  width: number,
  height: number,
  greys: Uint8Array,
  onDownload: ModelProgress,
): Promise<InpaintFill> {
  const bounds = areaBounds(greys, width, height)
  if (bounds === undefined) throw new BrowserModelError(NOTHING_TO_REMOVE)
  const crop = inpaintCrop(bounds, { width, height }, model.input)
  const session = await loaded(model, onDownload)
  const ort = await loadRuntime()
  const { image, mask } = inpaintTensors(
    pixels,
    width,
    height,
    greys,
    crop,
    model.input.size,
  )
  const output = await filled(ort, model, session, image, mask)
  return inpaintFill(output, crop, greys, width, {
    size: model.input.size,
    max: model.output.max,
  })
}

/** Frees the inpainting models loaded in this browser, as when the page goes away. */
export async function releaseBrowserInpaintModels(): Promise<void> {
  const loading = [...sessions.values()]
  sessions.clear()
  for (const settled of await Promise.allSettled(loading))
    if (settled.status === 'fulfilled') await settled.value.release()
}
