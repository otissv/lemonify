import { decodeLut, LutFileError } from '@/features/luts/lut'
import type { Lut } from '@/features/luts/lut'

/** How many decoded LUTs the browser keeps, the least recently used forgotten first. */
const KEPT_LUTS = 4

export type FetchLut = (path: string) => Promise<Response>

/**
 * The LUTs the browser engines draw with, read from the server. A LUT never
 * changes, so one is read once for every drawing that wants it, and the last
 * few are kept.
 */
export class LutLoader {
  readonly #kept = new Map<string, Promise<Lut>>()

  constructor(
    private readonly fetchLut: FetchLut = (path) => fetch(path),
    private readonly kept: number = KEPT_LUTS,
  ) {}

  /** The LUT at `path`; the read goes on for others when `signal` aborts. */
  lut(path: string, signal: AbortSignal): Promise<Lut> {
    if (signal.aborted) return Promise.reject(signal.reason)
    const known = this.#kept.get(path)
    if (known !== undefined) {
      this.#kept.delete(path)
      this.#kept.set(path, known)
      return known
    }
    const reading = this.#read(path)
    this.#kept.set(path, reading)
    reading.catch(() => {
      if (this.#kept.get(path) === reading) this.#kept.delete(path)
    })
    for (const oldest of this.#kept.keys()) {
      if (this.#kept.size <= this.kept) break
      this.#kept.delete(oldest)
    }
    return reading
  }

  async #read(path: string): Promise<Lut> {
    const response = await this.fetchLut(path)
    if (!response.ok) throw new LutFileError('The LUT could not be read.')
    return decodeLut(new Uint8Array(await response.arrayBuffer()))
  }
}

const LUTS = new LutLoader()

/** The LUTs at `paths`, by path. */
export async function readLuts(
  paths: ReadonlyArray<string>,
  signal: AbortSignal,
  loader: LutLoader = LUTS,
): Promise<ReadonlyMap<string, Lut>> {
  const entries = await Promise.all(
    paths.map(
      async (path): Promise<[string, Lut]> => [
        path,
        await loader.lut(path, signal),
      ],
    ),
  )
  return new Map(entries)
}
