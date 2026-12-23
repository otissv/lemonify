import type { DocumentView } from '@/features/documents/document'
import type { JobView } from '@/features/jobs/job-view'

import type { ClickSelectService } from '../services/click-select-service.ts'
import { onStep } from './handler-context.ts'
import type { StepContext } from './handler-context.ts'

type ClickSelect = Pick<ClickSelectService, keyof ClickSelectService>

export class ClickSelectHandler {
  readonly #clicks: ClickSelect

  constructor(clicks: ClickSelect) {
    this.#clicks = clicks
  }

  queue(context: StepContext): Promise<JobView> {
    return this.#clicks.queue(context.actor, onStep(context))
  }

  preview(context: StepContext): Promise<JobView> {
    return this.#clicks.queuePreview(context.actor, onStep(context))
  }

  add(context: StepContext): Promise<DocumentView> {
    return this.#clicks.addMatte(context.actor, onStep(context))
  }
}
