import type { PlacedPicture } from '@/features/ai/picture-base64'

import type { LayerPictureService } from '../services/layer-picture-service.ts'
import type { LayerContext } from './handler-context.ts'
import { base64Of } from './base64.ts'

type LayerPictures = Pick<LayerPictureService, 'picture'>

export class LayerPictureHandler {
  readonly #pictures: LayerPictures

  constructor(pictures: LayerPictures) {
    this.#pictures = pictures
  }

  async picture({ actor, params }: LayerContext): Promise<PlacedPicture> {
    const { picture, left, top } = await this.#pictures.picture(
      actor,
      params.id,
      params.layerId,
    )
    return { picture: base64Of(picture), left, top }
  }
}
