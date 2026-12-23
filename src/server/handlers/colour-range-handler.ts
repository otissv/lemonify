import type { MaskStep } from '@/features/masks/mask'
import type { SelectionShape } from '@/features/painting/selection'

import type { ColourRangeService } from '../services/colour-range-service.ts'
import type { LayerContext, StepContext } from './handler-context.ts'

type ColourRanges = Pick<ColourRangeService, keyof ColourRangeService>

export class ColourRangeHandler {
  readonly #ranges: ColourRanges

  constructor(ranges: ColourRanges) {
    this.#ranges = ranges
  }

  selection({ actor, params, body }: LayerContext): Promise<SelectionShape> {
    return this.#ranges.selectionShape(actor, params.id, params.layerId, body)
  }

  maskPart({ actor, params, body }: StepContext): Promise<MaskStep> {
    return this.#ranges.maskPart(actor, params.id, params.stepId, body)
  }
}
