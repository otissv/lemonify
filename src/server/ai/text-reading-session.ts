import { AiEngineError } from './ai-engine.ts'
import type {
  TextDetectorSession,
  TextReaderSession,
  TextReadingSessions,
} from './text-reading-engine.ts'

type Ort = typeof import('onnxruntime-node')
type Session = Awaited<ReturnType<Ort['InferenceSession']['create']>>
type Tensor = InstanceType<Ort['Tensor']>

const READER_HEIGHT = 48

async function loadRuntime(): Promise<Ort> {
  // ONNX Runtime reports usage to Microsoft unless told not to, read when it first loads; Lemonify sends nothing about its users anywhere.
  process.env.ORT_DISABLE_TELEMETRY = '1'
  return import('onnxruntime-node')
}

function cpuSession(ort: Ort, file: string): Promise<Session> {
  return ort.InferenceSession.create(file, {
    executionProviders: ['cpu'],
    graphOptimizationLevel: 'all',
    logSeverityLevel: 3,
  })
}

/** Runs a graph with one input and gives its one output's numbers, freeing every tensor. */
async function runOnce(
  ort: Ort,
  session: Session,
  planes: Float32Array,
  dims: number[],
): Promise<Float32Array> {
  const [input] = session.inputNames
  const [output] = session.outputNames
  if (input === undefined || output === undefined)
    throw new AiEngineError('Reading the text in a picture failed.', {
      detail: 'A PaddleOCR graph has no input or output.',
    })
  const feed = new ort.Tensor('float32', planes, dims)
  let outputs: Record<string, Tensor> = {}
  try {
    outputs = await session.run({ [input]: feed })
    const data = outputs[output]?.data
    if (!(data instanceof Float32Array))
      throw new AiEngineError('Reading the text in a picture failed.', {
        detail: `PaddleOCR gave no float32 ${output}.`,
      })
    return data.slice()
  } finally {
    feed.dispose()
    for (const tensor of Object.values(outputs)) tensor.dispose()
  }
}

class OrtTextDetector implements TextDetectorSession {
  readonly #ort: Ort
  readonly #session: Session
  constructor(ort: Ort, session: Session) {
    this.#ort = ort
    this.#session = session
  }
  run(
    planes: Float32Array,
    width: number,
    height: number,
  ): Promise<Float32Array> {
    return runOnce(this.#ort, this.#session, planes, [1, 3, height, width])
  }
  release(): Promise<void> {
    return this.#session.release()
  }
}

class OrtTextReader implements TextReaderSession {
  readonly #ort: Ort
  readonly #session: Session
  constructor(ort: Ort, session: Session) {
    this.#ort = ort
    this.#session = session
  }
  run(planes: Float32Array, width: number): Promise<Float32Array> {
    return runOnce(this.#ort, this.#session, planes, [
      1,
      3,
      READER_HEIGHT,
      width,
    ])
  }
  release(): Promise<void> {
    return this.#session.release()
  }
}

/** PaddleOCR's text finder and readers on ONNX Runtime for Node, on the CPU (AI tools decisions 92 and 94). */
export const onnxRuntimeTextSessions: TextReadingSessions = {
  async detector(file) {
    const ort = await loadRuntime()
    return new OrtTextDetector(ort, await cpuSession(ort, file))
  },
  async reader(file) {
    const ort = await loadRuntime()
    return new OrtTextReader(ort, await cpuSession(ort, file))
  },
}
