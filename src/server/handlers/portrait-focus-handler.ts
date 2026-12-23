import type { DocumentView } from '@/features/documents/document'
import type { JobView } from '@/features/jobs/job-view'
import type { PictureBefore } from '@/features/portrait-focus/portrait-focus-requests'

import { StreamedFile } from '../http/streamed-file.ts'
import type { PortraitFocusService } from '../services/portrait-focus-service.ts'
import { base64Of } from './base64.ts'
import { onStep } from './handler-context.ts'
import type { HandlerContext, StepContext } from './handler-context.ts'

const DEPTH_MEDIA_TYPE = 'image/png'

type PortraitFocus = Pick<PortraitFocusService, keyof PortraitFocusService>

export class PortraitFocusHandler {
  readonly #focus: PortraitFocus

  constructor(focus: PortraitFocus) {
    this.#focus = focus
  }

  queueDepth(context: StepContext): Promise<JobView> {
    return this.#focus.queueDepth(context.actor, onStep(context))
  }

  async pictureBefore({ actor, params }: StepContext): Promise<PictureBefore> {
    const { png, from } = await this.#focus.pictureBefore(
      actor,
      params.id,
      params.stepId,
    )
    return { picture: base64Of(png), from }
  }

  addDepth(context: StepContext): Promise<DocumentView> {
    return this.#focus.saveDepth(context.actor, onStep(context))
  }

  focusAt(context: StepContext): Promise<DocumentView> {
    return this.#focus.focusAt(context.actor, onStep(context))
  }

  async depth({
    actor,
    params,
  }: HandlerContext & { params: { digest: string } }): Promise<StreamedFile> {
    return StreamedFile.ofPicture(
      await this.#focus.depthPicture(actor, params.digest),
      DEPTH_MEDIA_TYPE,
    )
  }
}
