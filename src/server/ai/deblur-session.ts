import type { DeblurModel } from '@/lib/ai/deblur-catalogue'

import type { OnnxDevice } from '../config/config.ts'
import { AiEngineError } from './ai-engine.ts'
import type { DeblurSession } from './deblur-engine.ts'

/** Restormer on ONNX Runtime for Node (AI tools decisions 2 and 65): WebGPU through Dawn on Vulkan, or the CPU. */
export async function onnxRuntimeDeblurSession(
  file: string,
  device: OnnxDevice,
  model: DeblurModel,
): Promise<DeblurSession> {
  // ONNX Runtime reports usage to Microsoft unless told not to, read when it first loads; Lemonify sends nothing about its users anywhere.
  process.env.ORT_DISABLE_TELEMETRY = '1'
  const ort = await import('onnxruntime-node')
  const session = await ort.InferenceSession.create(file, {
    executionProviders: [device],
    graphOptimizationLevel: 'all',
    logSeverityLevel: 3,
  })
  const { tile, name } = model.input
  return {
    async run(input) {
      const feed = new ort.Tensor('float32', input, [1, 3, tile, tile])
      try {
        const outputs = await session.run({ [name]: feed })
        const output = outputs[model.output.name]
        if (output === undefined || !(output.data instanceof Float32Array))
          throw new AiEngineError(
            `${model.description} gave no ${model.output.name} picture.`,
          )
        const data = output.data.slice()
        for (const value of Object.values(outputs)) value.dispose()
        return data
      } finally {
        feed.dispose()
      }
    },
    release: () => session.release(),
  }
}
