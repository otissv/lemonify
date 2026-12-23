import type { StepMask } from '@/features/masks/mask'
import type { DrawnMask } from '@/features/masks/mask-requests'
import type { SelectionShape } from '@/features/painting/selection'

import type { MaskService } from '../services/mask-service.ts'
import type { HandlerContext, StepContext } from './handler-context.ts'

type Masks = Pick<MaskService, keyof MaskService>
type OnLayer = HandlerContext & {
  params: { id: string; stepId: string; layerId: string }
}
type OnOtherStep = HandlerContext & {
  params: { id: string; stepId: string; toId: string }
}

export class MaskHandler {
  readonly #masks: Masks

  constructor(masks: Masks) {
    this.#masks = masks
  }

  asSelection({ actor, params }: OnLayer): Promise<SelectionShape> {
    const { id, stepId, layerId } = params
    return this.#masks.loadedMaskShape(actor, id, stepId, layerId)
  }

  forStep({ actor, params }: OnOtherStep): Promise<StepMask> {
    const { id, stepId, toId } = params
    return this.#masks.transferredMask(actor, id, stepId, toId)
  }

  view({ actor, params, body }: StepContext): Promise<DrawnMask> {
    return this.#masks.maskView(actor, params.id, params.stepId, body)
  }

  outline({ actor, body }: HandlerContext): Promise<DrawnMask> {
    return this.#masks.selectionOutline(actor, body)
  }
}
