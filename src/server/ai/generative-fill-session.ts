import type { OnnxDevice } from '../config/config.ts'
import type {
  FillGraph,
  GraphOutputs,
  GraphSession,
} from './generative-fill-graphs.ts'

/** One of generative fill's graphs on ONNX Runtime for Node (AI tools decisions 100 and 106): WebGPU through Dawn on Vulkan, or the CPU. Its weights files are read from beside it. */
export async function onnxRuntimeGraph(
  _graph: FillGraph,
  file: string,
  device: OnnxDevice,
  optimization: 'all' | 'disabled' = 'all',
): Promise<GraphSession> {
  // ONNX Runtime reports usage to Microsoft unless told not to, read when it first loads; Lemonify sends nothing about its users anywhere.
  process.env.ORT_DISABLE_TELEMETRY = '1'
  const ort = await import('onnxruntime-node')
  const session = await ort.InferenceSession.create(file, {
    executionProviders: [device],
    graphOptimizationLevel: optimization,
    logSeverityLevel: 3,
  })
  return {
    async run(feeds) {
      const tensors: Record<string, InstanceType<typeof ort.Tensor>> = {}
      for (const [name, { type, data, dims }] of Object.entries(feeds))
        tensors[name] = new ort.Tensor(type, data, [...dims])
      try {
        const outputs = await session.run(tensors)
        const results: GraphOutputs = {}
        for (const [name, value] of Object.entries(outputs)) {
          if (value.data instanceof Float32Array)
            results[name] = value.data.slice()
          value.dispose()
        }
        return results
      } finally {
        for (const tensor of Object.values(tensors)) tensor.dispose()
      }
    },
    release: () => session.release(),
  }
}
