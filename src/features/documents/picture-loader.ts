import { loadPictureInfo, loadTile } from '@/features/documents/load-picture'
import type { PictureSize } from '@/features/pipeline/canvas'
import type { TileAddress } from '@/lib/images/tile-pyramid'

/** How many pictures the loader remembers the sizes of. */
const REMEMBERED_PICTURES = 1000

/** How the loader reads a picture's size and its tiles. */
export interface PictureReads {
  info(picture: string, signal: AbortSignal): Promise<PictureSize>
  tile(
    picture: string,
    tile: TileAddress,
    signal: AbortSignal,
  ): Promise<ImageBitmap>
}

const FROM_THE_SERVER: PictureReads = { info: loadPictureInfo, tile: loadTile }

/** A size being read for everyone who asked for it, stopped only when every one of them has stopped waiting. */
interface SharedRead {
  controller: AbortController
  waiting: number
}

/** Waits for `value` until `signal` says the caller no longer wants it, then rejects with its reason and calls `leave`. */
function waitUnlessAborted<T>(
  value: Promise<T>,
  signal: AbortSignal,
  leave: () => void,
): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    const handleAbort = (): void => {
      leave()
      reject(signal.reason)
    }
    signal.addEventListener('abort', handleAbort, { once: true })
    value.then(
      (result) => {
        signal.removeEventListener('abort', handleAbort)
        resolve(result)
      },
      (error: unknown) => {
        signal.removeEventListener('abort', handleAbort)
        reject(error)
      },
    )
  })
}

/**
 * Reads the pictures the browser engine draws from, kept as tiles: preview
 * copies and the server's pictures (decisions 4 and 27 of the browser
 * preview to-do). It remembers each picture's size, so a render is planned
 * without fetching it again, and reads a tile only when the engine asks for
 * one it does not keep. A size is read once for every drawing that asks for
 * it at the same time, so one drawing given up does not stop the read the
 * others wait on; the read is stopped only when all of them have given up.
 */
export class PictureLoader {
  /** Least recently used first; a size still being read is its promise. */
  readonly #sizes = new Map<string, Promise<PictureSize>>()
  readonly #reading = new Map<string, SharedRead>()

  constructor(
    private readonly reads: PictureReads = FROM_THE_SERVER,
    private readonly remembered: number = REMEMBERED_PICTURES,
  ) {}

  size(picture: string, signal: AbortSignal): Promise<PictureSize> {
    if (signal.aborted) return Promise.reject(signal.reason)
    const known = this.#sizes.get(picture) ?? this.#read(picture)
    this.#remember(picture, known)
    const shared = this.#reading.get(picture)
    if (shared === undefined) return known
    shared.waiting += 1
    return waitUnlessAborted(known, signal, () => {
      shared.waiting -= 1
      if (shared.waiting === 0) this.#stop(picture, shared, known)
    })
  }

  /** One tile's pixels for the engine, which the caller then owns. */
  tile(
    picture: string,
    tile: TileAddress,
    signal: AbortSignal,
  ): Promise<ImageBitmap> {
    return this.reads.tile(picture, tile, signal)
  }

  /** Forgets a picture, so its size is read again the next time. */
  forget(picture: string): void {
    this.#sizes.delete(picture)
  }

  clear(): void {
    this.#sizes.clear()
  }

  /** Stops a read no one waits for, and forgets it at once, so a drawing that asks next reads again rather than taking the stopped read. */
  #stop(
    picture: string,
    shared: SharedRead,
    reading: Promise<PictureSize>,
  ): void {
    if (this.#reading.get(picture) === shared) this.#reading.delete(picture)
    if (this.#sizes.get(picture) === reading) this.#sizes.delete(picture)
    shared.controller.abort()
  }

  #read(picture: string): Promise<PictureSize> {
    const controller = new AbortController()
    const shared: SharedRead = { controller, waiting: 0 }
    const reading = this.reads.info(picture, controller.signal)
    this.#reading.set(picture, shared)
    const settle = (): void => {
      if (this.#reading.get(picture) === shared) this.#reading.delete(picture)
    }
    reading.then(settle, () => {
      settle()
      if (this.#sizes.get(picture) === reading) this.#sizes.delete(picture)
    })
    return reading
  }

  #remember(picture: string, size: Promise<PictureSize>): void {
    this.#sizes.delete(picture)
    this.#sizes.set(picture, size)
    for (const oldest of this.#sizes.keys()) {
      if (this.#sizes.size <= this.remembered) break
      this.#sizes.delete(oldest)
    }
  }
}

/** The pictures every document's engine drawing reads, so a picture's size is read once for all of them. */
export const enginePictures = new PictureLoader()
