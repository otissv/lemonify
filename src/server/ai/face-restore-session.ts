import type { FaceRestoreModel } from '@/lib/ai/face-restore-catalogue'
import { detectorOutputNames } from '@/lib/ai/face-restore'
import type { DetectorOutputs } from '@/lib/ai/face-restore'
import type { FaceRestoreModelPaths } from '@/lib/ai/onnx-models'

import type { OnnxDevice } from '../config/config.ts'
import { AiEngineError } from './ai-engine.ts'
import type { FaceRestoreSession } from './face-restore-engine.ts'

type Ort = typeof import('onnxruntime-node')
type Session = Awaited<ReturnType<Ort['InferenceSession']['create']>>

const RGB = 3

async function outputsOf(
  ort: Ort,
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
        const value = outputs[name]
        if (value === undefined || !(value.data instanceof Float32Array))
          throw new AiEngineError(`${description} gave no ${name}.`)
        read[name] = value.data.slice()
      }
      return read
    } finally {
      for (const value of Object.values(outputs)) value.dispose()
    }
  } finally {
    feed.dispose()
  }
}

/** RestoreFormer++ and YuNet on ONNX Runtime for Node (AI tools decisions 2 and 41): WebGPU through Dawn on Vulkan, or the CPU. Only the outputs used are asked for, so the restoring model's other outputs are not copied back. */
export async function onnxRuntimeFaceRestoreSession(
  paths: FaceRestoreModelPaths,
  device: OnnxDevice,
  model: FaceRestoreModel,
): Promise<FaceRestoreSession> {
  // ONNX Runtime reports usage to Microsoft unless told not to, read when it first loads; Lemonify sends nothing about its users anywhere.
  process.env.ORT_DISABLE_TELEMETRY = '1'
  const ort = await import('onnxruntime-node')
  const options = {
    executionProviders: [device],
    graphOptimizationLevel: 'all',
    logSeverityLevel: 3,
  } as const
  const detector = await ort.InferenceSession.create(paths.detector, options)
  let restorer: Session
  try {
    restorer = await ort.InferenceSession.create(paths.restorer, options)
  } catch (error) {
    await detector.release()
    throw error
  }
  const finderOutputs = detectorOutputNames()
  return {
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
        throw new AiEngineError(`${model.description} gave no face.`)
      return restored
    },
    async release() {
      await Promise.all([detector.release(), restorer.release()])
    },
  }
}
