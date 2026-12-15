import type { OnnxDevice } from '../config/config.ts'
import { CpuReason } from './placed-sessions.ts'
import { isGpuOutOfMemory } from './gpu-memory.ts'

/** Generative fill's five graphs (AI tools decision 100). */
export type FillGraph =
  | 'textEncoder'
  | 'prior'
  | 'decoder'
  | 'movqEncoder'
  | 'movqDecoder'

/** One input of a graph, in the element type the graph takes. */
export type GraphTensor =
  | { type: 'float32'; data: Float32Array; dims: readonly number[] }
  | { type: 'int64'; data: BigInt64Array; dims: readonly number[] }
  | { type: 'bool'; data: Uint8Array; dims: readonly number[] }

export type GraphFeeds = Record<string, GraphTensor>
export type GraphOutputs = Record<string, Float32Array>

/** A loaded graph. */
export interface GraphSession {
  run(feeds: GraphFeeds): Promise<GraphOutputs>
  /** Frees the graph's native memory; the session is not used again. */
  release(): Promise<void>
}

export type GraphLoader = (
  graph: FillGraph,
  file: string,
  device: OnnxDevice,
) => Promise<GraphSession>

export interface GraphPlacementOptions {
  /** Where the server runs its models (`LEMONIFY_ONNX_DEVICE`). */
  device: OnnxDevice
  load: GraphLoader
  /** The free graphics memory now, or undefined when it cannot be read. */
  freeGpuBytes: () => Promise<number | undefined>
  onCpu: (reason: CpuReason) => void
}

async function used<Result>(
  session: GraphSession,
  use: (session: GraphSession) => Promise<Result>,
): Promise<Result> {
  try {
    return await use(session)
  } finally {
    await session.release()
  }
}

/**
 * Runs each graph alone (AI tools decision 101): it is loaded, used and freed
 * before the next one loads, so the card holds one graph at a time. A graph
 * with a graphics memory need runs on the GPU when that much is free and on
 * the CPU when it is not, or when the GPU runs out of memory anyway (decision
 * 49); MoVQ, which has none, always runs on the CPU (decision 106).
 */
export class GraphPlacement {
  readonly #options: GraphPlacementOptions

  constructor(options: GraphPlacementOptions) {
    this.#options = options
  }

  async run<Result>(
    graph: FillGraph,
    file: string,
    gpuBytes: number | undefined,
    use: (session: GraphSession) => Promise<Result>,
  ): Promise<Result> {
    const { device, load, freeGpuBytes, onCpu } = this.#options
    const onCpuOnly = async (): Promise<Result> =>
      used(await load(graph, file, 'cpu'), use)
    if (device === 'cpu' || gpuBytes === undefined) return onCpuOnly()
    const free = await freeGpuBytes()
    if (free !== undefined && free < gpuBytes) {
      onCpu(CpuReason.NoRoom)
      return onCpuOnly()
    }
    try {
      return await used(await load(graph, file, 'webgpu'), use)
    } catch (error) {
      if (!isGpuOutOfMemory(error)) throw error
      onCpu(CpuReason.RanOut)
      return onCpuOnly()
    }
  }
}
