import type { SegmentModel } from '@/lib/ai/segment-catalogue'
import type { SegmentModelPaths } from '@/lib/ai/onnx-models'

import type { OnnxDevice } from '../config/config.ts'
import { AiEngineError } from './ai-engine.ts'
import type { SegmentEmbedding, SegmentSession } from './segment-engine.ts'

type Ort = typeof import('onnxruntime-node')
type Tensor = InstanceType<Ort['Tensor']>

/** The decoder's masks come as batch × prompts × masks × height × width. */
const MASK_DIMENSIONS = 5

class TensorEmbedding implements SegmentEmbedding {
  constructor(readonly tensors: Readonly<Record<string, Tensor>>) {}
  release(): void {
    for (const tensor of Object.values(this.tensors)) tensor.dispose()
  }
}

function floats(tensor: Tensor | undefined, what: string): Float32Array {
  if (tensor === undefined || !(tensor.data instanceof Float32Array))
    throw new AiEngineError(`The model gave no ${what}.`)
  return tensor.data
}

/**
 * SAM 2 on ONNX Runtime for Node (AI tools decisions 2 and 12): WebGPU
 * through Dawn on Vulkan, or the CPU. Each graph is loaded from its path, so
 * ONNX Runtime reads its weights from beside it.
 */
export async function onnxRuntimeSegmentSession(
  paths: SegmentModelPaths,
  device: OnnxDevice,
  model: SegmentModel,
): Promise<SegmentSession> {
  // ONNX Runtime reports usage to Microsoft unless told not to, read when it first loads; Lemonify sends nothing about its users anywhere.
  process.env.ORT_DISABLE_TELEMETRY = '1'
  const ort = await import('onnxruntime-node')
  const options = {
    executionProviders: [device],
    graphOptimizationLevel: 'all',
    logSeverityLevel: 3,
  } as const
  const encoder = await ort.InferenceSession.create(paths.encoder, options)
  const decoder = await ort.InferenceSession.create(
    paths.decoder,
    options,
  ).catch(async (error: unknown) => {
    await encoder.release()
    throw error
  })
  const { size } = model.input
  return {
    async encode(input) {
      const pixels = new ort.Tensor('float32', input, [1, 3, size, size])
      try {
        const outputs = await encoder.run({ [model.encoder.input]: pixels })
        const kept: Record<string, Tensor> = {}
        for (const name of model.encoder.outputs) {
          const output = outputs[name]
          if (output === undefined)
            throw new AiEngineError(`The model gave no ${name}.`)
          kept[name] = output
        }
        return new TensorEmbedding(kept)
      } finally {
        pixels.dispose()
      }
    },
    async decode(embedding, prompt) {
      if (!(embedding instanceof TensorEmbedding))
        throw new AiEngineError('That picture was not encoded by this model.')
      const { decoder: names } = model
      const feeds: Record<string, Tensor> = {
        [names.points]: new ort.Tensor('float32', prompt.points, [
          1,
          1,
          prompt.count,
          2,
        ]),
        [names.labels]: new ort.Tensor('int64', prompt.labels, [
          1,
          1,
          prompt.count,
        ]),
        [names.boxes]: new ort.Tensor(
          'float32',
          prompt.box ?? new Float32Array(0),
          [1, prompt.box === undefined ? 0 : 1, 4],
        ),
      }
      try {
        const outputs = await decoder.run({ ...embedding.tensors, ...feeds })
        const masks = outputs[names.masks]
        const dims = masks?.dims ?? []
        if (dims.length !== MASK_DIMENSIONS)
          throw new AiEngineError(
            'The model gave masks of an unexpected shape.',
          )
        const answer = {
          masks: floats(masks, names.masks).slice(),
          scores: floats(outputs[names.scores], names.scores).slice(),
          count: dims[2] ?? 0,
          height: dims[3] ?? 0,
          width: dims[4] ?? 0,
        }
        for (const output of Object.values(outputs)) output.dispose()
        return answer
      } finally {
        for (const feed of Object.values(feeds)) feed.dispose()
      }
    },
    async release() {
      await Promise.all([encoder.release(), decoder.release()])
    },
  }
}
