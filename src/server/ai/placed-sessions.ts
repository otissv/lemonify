import type { OnnxDevice } from '../config/config.ts'
import { isGpuOutOfMemory } from './gpu-memory.ts'

/** Why a model ran on the CPU on a server that runs on the GPU (AI tools decision 49). */
export enum CpuReason {
  /** The free graphics memory was less than the model needs. */
  NoRoom = 'no-room',
  /** The GPU ran out of memory while the model loaded or ran. */
  RanOut = 'ran-out',
}

/** A loaded model that frees its native memory when released. */
export interface ReleasableSession {
  release(): Promise<void>
}

/** An engine's session, with the device it was loaded on. */
export interface Placed<Session> extends ReleasableSession {
  session: Session
  device: OnnxDevice
}

export interface PlacedSessionsOptions {
  /** Where the server runs its models (`LEMONIFY_ONNX_DEVICE`). */
  device: OnnxDevice
  /** The free graphics memory now, or undefined when it cannot be read. */
  freeGpuBytes: () => Promise<number | undefined>
}

/**
 * The loaded models of one engine, each on the GPU when it fits and on the
 * CPU when it does not (AI tools decision 49). Before a model is loaded on
 * the GPU, its graphics memory need is compared with the free memory; when
 * the GPU runs out of memory anyway, while loading or running, its copy is
 * freed and the same work is done on the CPU, where the model then stays
 * until the pool is closed, so it is not loaded on the GPU and run out of
 * memory again for every picture. A model that did not fit is placed again
 * for each picture, so it moves to the GPU once there is room. Any other
 * failure is passed on.
 */
export class PlacedSessions<Session extends ReleasableSession> {
  readonly #options: PlacedSessionsOptions
  readonly #sessions = new Map<string, Promise<Session>>()
  /** The models the GPU ran out of memory with. */
  readonly #ranOut = new Set<string>()

  constructor(options: PlacedSessionsOptions) {
    this.#options = options
  }

  /** Runs `use` with model `key`, loading it with `load` where it fits; `onCpu` hears when the GPU was wanted but the CPU used. */
  async run<Result>(
    key: string,
    needBytes: number,
    load: (device: OnnxDevice) => Promise<Session>,
    use: (session: Session) => Promise<Result>,
    onCpu: (reason: CpuReason) => void,
  ): Promise<Result> {
    if (this.#options.device === 'cpu')
      return use(await this.#loaded(key, 'cpu', load))
    if (this.#ranOut.has(key)) {
      onCpu(CpuReason.RanOut)
      return use(await this.#loaded(key, 'cpu', load))
    }
    const onGpu = this.#sessions.get(this.#slot(key, 'webgpu'))
    if (onGpu === undefined && !(await this.#fits(needBytes))) {
      onCpu(CpuReason.NoRoom)
      return use(await this.#loaded(key, 'cpu', load))
    }
    try {
      return await use(await this.#loaded(key, 'webgpu', load))
    } catch (error) {
      if (!isGpuOutOfMemory(error)) throw error
      await this.#forget(key, 'webgpu')
      this.#ranOut.add(key)
      onCpu(CpuReason.RanOut)
      return use(await this.#loaded(key, 'cpu', load))
    }
  }

  /** Frees the models loaded on the GPU, for a tool that needs the card to itself (AI tools decision 101); they load again when next used. */
  async releaseGpu(): Promise<void> {
    const prefix = this.#slot('', 'webgpu')
    const keys: string[] = []
    for (const slot of this.#sessions.keys())
      if (slot.startsWith(prefix)) keys.push(slot.slice(prefix.length))
    for (const key of keys) await this.#forget(key, 'webgpu')
  }

  async close(): Promise<void> {
    const loading = [...this.#sessions.values()]
    this.#sessions.clear()
    this.#ranOut.clear()
    for (const session of await Promise.allSettled(loading))
      if (session.status === 'fulfilled') await session.value.release()
  }

  async #fits(needBytes: number): Promise<boolean> {
    const free = await this.#options.freeGpuBytes()
    return free === undefined || needBytes <= free
  }

  #slot(key: string, device: OnnxDevice): string {
    return `${device}:${key}`
  }

  #loaded(
    key: string,
    device: OnnxDevice,
    load: (device: OnnxDevice) => Promise<Session>,
  ): Promise<Session> {
    const slot = this.#slot(key, device)
    const kept = this.#sessions.get(slot)
    if (kept !== undefined) return kept
    const loading = load(device)
    this.#sessions.set(slot, loading)
    loading.catch(() => this.#sessions.delete(slot))
    return loading
  }

  async #forget(key: string, device: OnnxDevice): Promise<void> {
    const slot = this.#slot(key, device)
    const kept = this.#sessions.get(slot)
    this.#sessions.delete(slot)
    const settled = await Promise.allSettled([kept])
    const [session] = settled
    if (session?.status === 'fulfilled' && session.value !== undefined)
      await session.value.release()
  }
}
