import {
  BrowserModelError,
  cachedModelFile,
  loadRuntime,
} from '@/features/ai/browser-onnx'
import type { ModelProgress, OrtWeb } from '@/features/ai/browser-onnx'
import { FACE_RESTORE_STRENGTH } from '@/features/ai/ai-tools'
import { detectorOutputNames } from '@/lib/ai/face-restore'
import type { DetectorOutputs } from '@/lib/ai/face-restore'
import type { FaceRestoreModel } from '@/lib/ai/face-restore-catalogue'
import { restoredFaces } from '@/lib/ai/face-restore-run'
import type { PinnedFile } from '@/lib/models/pinned'

type Session = Awaited<ReturnType<OrtWeb['InferenceSession']['create']>>

const RGB = 3

/** The face finder and the restoring model, loaded together. */
interface Sessions {
  detector: Session
  restorer: Session
}

const sessions = new Map<string, Promise<Sessions>>()

/** What a run reports and how it is stopped. */
export interface BrowserFaceRestoreRun {
  /** How far the two models' download is. */
  onDownload: ModelProgress
  /** How many of the faces are done. */
  onWork: ModelProgress
  /** Stops the run before the next face. */
  signal: AbortSignal
}

async function create(ort: OrtWeb, data: ArrayBuffer): Promise<Session> {
  return ort.InferenceSession.create(new Uint8Array(data), {
    executionProviders: ['webgpu'],
    graphOptimizationLevel: 'all',
  })
}

async function load(
  model: FaceRestoreModel,
  onDownload: ModelProgress,
): Promise<Sessions> {
  const files: PinnedFile[] = [model.detector.file, model.file]
  const total = model.detector.file.bytes + model.file.bytes
  const received = files.map(() => 0)
  const fetchFile = (file: PinnedFile, index: number): Promise<ArrayBuffer> =>
    cachedModelFile(
      { model: model.name, description: model.description, file },
      (fraction) => {
        received[index] = fraction * file.bytes
        onDownload((received[0] ?? 0) / total + (received[1] ?? 0) / total)
      },
    )
  const [ort, finder, restoring] = await Promise.all([
    loadRuntime(),
    fetchFile(model.detector.file, 0),
    fetchFile(model.file, 1),
  ])
  const detector = await create(ort, finder)
  try {
    return { detector, restorer: await create(ort, restoring) }
  } catch (error) {
    await detector.release()
    throw error
  }
}

function loaded(
  model: FaceRestoreModel,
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

async function outputsOf(
  ort: OrtWeb,
  session: Session,
  input: { name: string; size: number },
  data: Float32Array,
  names: string[],
  description: string,
): Promise<Record<string, Float32Array>> {
  const feed = new ort.Tensor('float32', data, [1, RGB, input.size, input.size])
  try {
    const outputs = await session.run({ [input.name]: feed }, names)
    try {
      const read: Record<string, Float32Array> = {}
      for (const name of names) {
        const values = await outputs[name]?.getData()
        if (!(values instanceof Float32Array))
          throw new BrowserModelError(`${description} gave no ${name}.`)
        read[name] = values.slice()
      }
      return read
    } finally {
      for (const output of Object.values(outputs)) output.dispose()
    }
  } finally {
    feed.dispose()
  }
}

/**
 * An RGBA picture with its faces restored in this browser on WebGPU, with
 * the same models and the same pixel work as the server (AI tools decisions
 * 42 to 45), as RGBA with the picture's own transparency. `strength` is in
 * per cent, as the step keeps it.
 */
export async function browserFaceRestore(
  model: FaceRestoreModel,
  pixels: Uint8Array,
  width: number,
  height: number,
  strength: number,
  run: BrowserFaceRestoreRun,
): Promise<Uint8Array> {
  run.signal.throwIfAborted()
  const { detector, restorer } = await loaded(model, run.onDownload)
  const ort = await loadRuntime()
  const finderOutputs = detectorOutputNames()
  return restoredFaces(
    model,
    { pixels, width, height },
    strength / FACE_RESTORE_STRENGTH.max,
    {
      detect: (input): Promise<DetectorOutputs> =>
        outputsOf(
          ort,
          detector,
          model.detector.input,
          input,
          finderOutputs,
          model.detector.description,
        ),
      async restore(input) {
        const outputs = await outputsOf(
          ort,
          restorer,
          model.input,
          input,
          [model.output.name],
          model.description,
        )
        const restored = outputs[model.output.name]
        if (restored === undefined)
          throw new BrowserModelError(`${model.description} gave no face.`)
        return restored
      },
      beforeFace: () => run.signal.throwIfAborted(),
      onWork: run.onWork,
    },
  )
}

/** Frees the face restoration models loaded in this browser, as when the page goes away. */
export async function releaseBrowserFaceRestoreModels(): Promise<void> {
  const loading = [...sessions.values()]
  sessions.clear()
  for (const settled of await Promise.allSettled(loading))
    if (settled.status === 'fulfilled')
      await Promise.all([
        settled.value.detector.release(),
        settled.value.restorer.release(),
      ])
}
