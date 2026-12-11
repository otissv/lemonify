import type { InpaintModel } from '@/lib/ai/inpaint-catalogue'

import type { OnnxDevice } from '../config/config.ts'
import { AiEngineError } from './ai-engine.ts'
import type { InpaintSession } from './inpaint-engine.ts'

/** LaMa on ONNX Runtime for Node (AI tools decisions 2 and 16): WebGPU through Dawn on Vulkan, or the CPU. */
export async function onnxRuntimeInpaintSession(
  file: string,
  device: OnnxDevice,
  model: InpaintModel,
): Promise<InpaintSession> {
  // ONNX Runtime reports usage to Microsoft unless told not to, read when it first loads; Lemonify sends nothing about its users anywhere.
  process.env.ORT_DISABLE_TELEMETRY = '1'
  const ort = await import('onnxruntime-node')
  const session = await ort.InferenceSession.create(file, {
    executionProviders: [device],
    graphOptimizationLevel: 'all',
    logSeverityLevel: 3,
  })
  const { size, image: imageName, mask: maskName } = model.input
  return {
    async run(image, mask) {
      const feeds = {
        [imageName]: new ort.Tensor('float32', image, [1, 3, size, size]),
        [maskName]: new ort.Tensor('float32', mask, [1, 1, size, size]),
      }
      try {
        const outputs = await session.run(feeds)
        const output = outputs[model.output.name]
        if (output === undefined || !(output.data instanceof Float32Array))
          throw new AiEngineError(
            `${model.description} gave no ${model.output.name} picture.`,
          )
        const data = output.data.slice()
        for (const value of Object.values(outputs)) value.dispose()
        return data
      } finally {
        for (const feed of Object.values(feeds)) feed.dispose()
      }
    },
    release: () => session.release(),
  }
}
