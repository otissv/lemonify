type Ort = typeof import('onnxruntime-node')

/**
 * Loads a model on the CPU that works with at most `threads` threads. Left to
 * itself ONNX Runtime takes every core for each model, so the CPU workers
 * together would leave none for the web server's requests.
 */
export async function createCpuSession(
  ort: Ort,
  file: string,
  threads: number,
): ReturnType<Ort['InferenceSession']['create']> {
  // ONNX Runtime reads 0 as every core.
  if (!Number.isInteger(threads) || threads < 1) {
    throw new RangeError(
      `A model needs a whole number of threads, not ${threads}.`,
    )
  }
  return ort.InferenceSession.create(file, {
    executionProviders: ['cpu'],
    graphOptimizationLevel: 'all',
    logSeverityLevel: 3,
    intraOpNumThreads: threads,
    interOpNumThreads: 1,
  })
}
