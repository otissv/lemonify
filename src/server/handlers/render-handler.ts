import type { PlanInputs } from '@/features/pipeline/plan/plan-inputs'

import type { RenderService } from '../services/render-service.ts'
import type { HandlerContext, ItemContext } from './handler-context.ts'

type Renders = Pick<RenderService, 'planInputs' | 'drawingPart'>

export class RenderHandler {
  readonly #renders: Renders

  constructor(renders: Renders) {
    this.#renders = renders
  }

  drawing({ actor, params }: ItemContext): Promise<PlanInputs> {
    return this.#renders.planInputs(actor, params.id)
  }

  drawingPart({
    actor,
    params,
  }: HandlerContext & { params: unknown }): Promise<PlanInputs> {
    return this.#renders.drawingPart(actor, params)
  }
}
