import type { Lut } from '@/features/luts/lut'
import { lutTilePixels } from '@/features/luts/lut-tile'
import {
  LutTileReplyType,
  LutTileRequestType,
} from '@/features/luts/lut-tile-protocol'
import type {
  LutTileReply,
  LutTileRequest,
} from '@/features/luts/lut-tile-protocol'
import { errorMessage } from '@/lib/error-message'

const NO_SAMPLE = 'No picture to preview the LUT on was asked for.'
const NOT_DRAWN = 'The LUT could not be drawn.'

/** What the renderer reads from outside: the sample as square RGBA pixels, and a LUT by where it is read. */
export interface LutTileSources {
  readSample(url: string): Promise<Uint8ClampedArray>
  readLut(path: string): Promise<Lut>
}

/**
 * Shows one sample through LUTs, a request at a time, as the render worker
 * asks. A render asked for after a sample waits for it and uses it, so the
 * order of the asks is the order of the pictures; a render cancelled before
 * its work starts is never done.
 */
export class LutTileRenderer {
  readonly #sources: LutTileSources
  #sample: Promise<Uint8ClampedArray> | undefined
  readonly #running = new Set<number>()
  readonly #cancelled = new Set<number>()

  constructor(sources: LutTileSources) {
    this.#sources = sources
  }

  /** The answer to a request, or none when it was cancelled. */
  handle(request: LutTileRequest): Promise<LutTileReply | undefined> {
    switch (request.type) {
      case LutTileRequestType.Sample:
        return this.#reading(request.id, request.url)
      case LutTileRequestType.Render:
        return this.#rendering(request.id, request.path)
      case LutTileRequestType.Cancel:
        if (this.#running.has(request.id)) this.#cancelled.add(request.id)
        return Promise.resolve(undefined)
    }
  }

  async #reading(id: number, url: string): Promise<LutTileReply> {
    const reading = this.#sources.readSample(url)
    this.#sample = reading
    try {
      await reading
      return { type: LutTileReplyType.Sampled, id }
    } catch (error) {
      return failed(id, error)
    }
  }

  async #rendering(
    id: number,
    path: string,
  ): Promise<LutTileReply | undefined> {
    const sample = this.#sample
    if (sample === undefined) {
      return { type: LutTileReplyType.Failed, id, message: NO_SAMPLE }
    }
    this.#running.add(id)
    try {
      const pixels = await sample
      if (this.#cancelled.has(id)) return undefined
      const lut = await this.#sources.readLut(path)
      if (this.#cancelled.has(id)) return undefined
      return {
        type: LutTileReplyType.Rendered,
        id,
        pixels: lutTilePixels(pixels, lut).buffer,
      }
    } catch (error) {
      return this.#cancelled.has(id) ? undefined : failed(id, error)
    } finally {
      this.#running.delete(id)
      this.#cancelled.delete(id)
    }
  }
}

function failed(id: number, error: unknown): LutTileReply {
  return {
    type: LutTileReplyType.Failed,
    id,
    message: errorMessage(error, NOT_DRAWN),
  }
}
