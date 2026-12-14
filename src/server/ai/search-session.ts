import type { SearchModel } from '@/lib/ai/search-catalogue'

import { AiEngineError } from './ai-engine.ts'
import type { SearchSessionFactories } from './search-engine.ts'

type Ort = typeof import('onnxruntime-node')
type Session = Awaited<ReturnType<Ort['InferenceSession']['create']>>

async function loadRuntime(): Promise<Ort> {
  // ONNX Runtime reports usage to Microsoft unless told not to, read when it first loads; Lemonify sends nothing about its users anywhere.
  process.env.ORT_DISABLE_TELEMETRY = '1'
  return import('onnxruntime-node')
}

async function cpuSession(ort: Ort, file: string): Promise<Session> {
  return ort.InferenceSession.create(file, {
    executionProviders: ['cpu'],
    graphOptimizationLevel: 'all',
    logSeverityLevel: 3,
  })
}

/** Runs one feed and gives a copy of the named output, freeing every tensor. */
async function runOne(
  session: Session,
  feed: Record<string, InstanceType<Ort['Tensor']>>,
  output: string,
  model: SearchModel,
): Promise<Float32Array> {
  try {
    const outputs = await session.run(feed)
    const wanted = outputs[output]
    const data = wanted?.data
    for (const value of Object.values(outputs)) value.dispose()
    if (!(data instanceof Float32Array))
      throw new AiEngineError('Search by meaning failed.', {
        detail: `${model.description} gave no float32 ${output}.`,
      })
    return data.slice()
  } finally {
    for (const tensor of Object.values(feed)) tensor.dispose()
  }
}

/** SigLIP 2's picture and text models on ONNX Runtime for Node, on the CPU (AI tools decision 78). */
export const onnxRuntimeSearchSessions: SearchSessionFactories = {
  async picture(file, model) {
    const ort = await loadRuntime()
    const session = await cpuSession(ort, file)
    const { input, output } = model.picture
    return {
      run: (pixels) =>
        runOne(
          session,
          {
            [input.name]: new ort.Tensor('float32', pixels, [
              1,
              3,
              input.size,
              input.size,
            ]),
          },
          output.name,
          model,
        ),
      release: () => session.release(),
    }
  },
  async text(file, model) {
    const ort = await loadRuntime()
    const session = await cpuSession(ort, file)
    const { input, output } = model.text
    return {
      run: (ids) =>
        runOne(
          session,
          { [input.name]: new ort.Tensor('int64', ids, [1, ids.length]) },
          output.name,
          model,
        ),
      release: () => session.release(),
    }
  },
}
