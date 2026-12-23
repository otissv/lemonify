import type { Actor } from '../domain/actor.ts'
import type { ObjectFills } from './object-fills.ts'

/** A pixel layer's own pixels as an RGBA PNG, and where they start in the layer's coordinates. */
export type LayerPicture = {
  picture: Uint8Array
  left: number
  top: number
}

/** Gives a browser the pixels its AI tools work on when they run there (AI tools decision 7), as the GPU worker reads them. */
export class LayerPictureService {
  readonly #fills: Pick<ObjectFills, 'target' | 'picture'>

  constructor(fills: Pick<ObjectFills, 'target' | 'picture'>) {
    this.#fills = fills
  }

  async picture(
    actor: Actor,
    documentId: string,
    layerId: string,
  ): Promise<LayerPicture> {
    const target = await this.#fills.target(actor, documentId, layerId)
    const { left, top } = target.raster
    return { picture: await this.#fills.picture(target), left, top }
  }
}
