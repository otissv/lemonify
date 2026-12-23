import type { StepMask } from '@/features/masks/mask'

import type { TransparencyMaskService } from '../services/transparency-mask-service.ts'
import type { LayerContext } from './handler-context.ts'

type TransparencyMasks = Pick<TransparencyMaskService, 'mask'>

export class TransparencyMaskHandler {
  readonly #masks: TransparencyMasks

  constructor(masks: TransparencyMasks) {
    this.#masks = masks
  }

  mask({ actor, params }: LayerContext): Promise<StepMask> {
    return this.#masks.mask(actor, params.id, params.layerId)
  }
}
