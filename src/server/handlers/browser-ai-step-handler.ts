import type { AiWork } from '@/features/ai/ai-tools'
import type { AiStepPicture, KeptResult } from '@/features/ai/browser-ai-step'

import type { BrowserAiSteps } from '../services/browser-ai-steps.ts'
import { base64Of } from './base64.ts'
import { onStep } from './handler-context.ts'
import type { StepContext } from './handler-context.ts'

type AiSteps = Pick<BrowserAiSteps, keyof BrowserAiSteps>

export class BrowserAiStepHandler {
  readonly #steps: AiSteps

  constructor(steps: AiSteps) {
    this.#steps = steps
  }

  work({ actor, params }: StepContext): Promise<AiWork> {
    return this.#steps.step(actor, params.id, params.stepId)
  }

  async picture({ actor, params }: StepContext): Promise<AiStepPicture> {
    const { png, key } = await this.#steps.picture(
      actor,
      params.id,
      params.stepId,
    )
    return { picture: base64Of(png), key }
  }

  save(context: StepContext): Promise<KeptResult> {
    return this.#steps.save(context.actor, onStep(context))
  }
}
