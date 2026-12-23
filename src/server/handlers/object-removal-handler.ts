import type { DocumentView } from '@/features/documents/document'
import type { JobView } from '@/features/jobs/job-view'

import type { ObjectRemovalService } from '../services/object-removal-service.ts'
import { onLayer } from './handler-context.ts'
import type { LayerContext } from './handler-context.ts'

type ObjectRemoval = Pick<ObjectRemovalService, keyof ObjectRemovalService>

export class ObjectRemovalHandler {
  readonly #removal: ObjectRemoval

  constructor(removal: ObjectRemoval) {
    this.#removal = removal
  }

  queue(context: LayerContext): Promise<JobView> {
    return this.#removal.queue(context.actor, onLayer(context))
  }

  add(context: LayerContext): Promise<DocumentView> {
    return this.#removal.addFill(context.actor, onLayer(context))
  }
}
