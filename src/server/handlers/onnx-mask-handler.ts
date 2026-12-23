import type { DocumentView } from '@/features/documents/document'
import type { JobView } from '@/features/jobs/job-view'

import type { OnnxMaskService } from '../services/onnx-mask-service.ts'
import { onStep } from './handler-context.ts'
import type { StepContext } from './handler-context.ts'

type OnnxMasks = Pick<OnnxMaskService, keyof OnnxMaskService>

export class OnnxMaskHandler {
  readonly #masks: OnnxMasks

  constructor(masks: OnnxMasks) {
    this.#masks = masks
  }

  queue(context: StepContext): Promise<JobView> {
    return this.#masks.queue(context.actor, onStep(context))
  }

  add(context: StepContext): Promise<DocumentView> {
    return this.#masks.addMatte(context.actor, onStep(context))
  }
}
