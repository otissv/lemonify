import { promptFits, shiftedPrompt } from '@/features/ai/click-prompt'
import type { ClickPrompt } from '@/features/ai/click-prompt'
import { AiToolId } from '@/features/ai/ai-tools'
import type { ClickSelectSettings } from '@/features/ai/ai-tools'
import {
  CLICK_SELECT_IMAGE,
  ClickSelectRequestSchema,
  ClickSelectTargetSchema,
} from '@/features/ai/click-select'
import type {
  ClickSelectRequest,
  ClickSelectTarget,
} from '@/features/ai/click-select'
import type { DocumentView } from '@/features/documents/document'
import {
  defaultSegmentModel,
  findSegmentModel,
} from '@/lib/ai/segment-catalogue'
import type { AiToolRegistry } from '../ai/ai-tool-registry.ts'
import type { Actor } from '../domain/actor.ts'
import { ValidationError } from '../errors.ts'
import { JobKind } from '../jobs/job-types.ts'
import type { JobPayload } from '../jobs/job-types.ts'
import { toView } from './job-service.ts'
import type { JobService } from './job-service.ts'
import type { JobView } from '@/features/jobs/job-view'
import type { MaskPartTarget } from './mask-part-placer.ts'
import type { MatteMasks } from './matte-masks.ts'
import { writtenIssueMessage } from '../../lib/zod-issue-message.ts'

const TOOL: AiToolId.ClickSelect = AiToolId.ClickSelect

/** The Job Apply queues, which changes the mask, or a preview, which changes nothing. */
type AiMaskJob =
  | {
      kind: JobKind.AiMask
      join: Extract<JobPayload, { kind: JobKind.AiMask }>['join']
      settings: ClickSelectSettings
    }
  | { kind: JobKind.AiMaskPreview; settings: ClickSelectSettings }
const INVALID = 'That request is not valid.'
const OFF_THE_LAYER =
  "A click or the box lies outside the layer's pixels. Click on the picture of the layer."

/** A pixel layer's own pixels, and where they start in the layer's coordinates. */
export interface LayerPicture {
  picture: Uint8Array
  left: number
  top: number
}

export interface ClickSelectServiceDeps {
  mattes: MatteMasks
  registry: AiToolRegistry
  jobs: JobService
}

function checkedTarget(request: ClickSelectTarget) {
  const result = ClickSelectTargetSchema.safeParse(request)
  if (result.success) return result.data
  throw new ValidationError(writtenIssueMessage(result.error, INVALID))
}

function checkedRequest(request: ClickSelectRequest) {
  const result = ClickSelectRequestSchema.safeParse(request)
  if (result.success) return result.data
  throw new ValidationError(writtenIssueMessage(result.error, INVALID))
}

function modelName(asked: string | undefined): string {
  if (asked === undefined) return defaultSegmentModel(TOOL).name
  if (findSegmentModel(TOOL, asked) === undefined)
    throw new ValidationError(
      `There is no model "${asked}" for Click to select.`,
    )
  return asked
}

/**
 * Click to select (AI tools decisions 12 to 15), for the website and the
 * command line alike. Apply queues a GPU Job that works out what the clicks
 * select and adds it to the step's mask as an image part (decision 14);
 * while the person clicks, the website asks for previews, which the GPU
 * worker answers from the picture it encoded on the first click (decision
 * 13) without changing the document. The website's Browser switch works it
 * out in the browser instead, from the layer's pixels given here, and hands
 * the matte back to be added the same way.
 */
export class ClickSelectService {
  readonly #deps: ClickSelectServiceDeps

  constructor(deps: ClickSelectServiceDeps) {
    this.#deps = deps
  }

  /** Queues the Job that works out what the clicks select and adds it to the mask, as `document step click-select` and Apply do. */
  async queue(actor: Actor, request: ClickSelectRequest): Promise<JobView> {
    const asked = checkedRequest(request)
    const { target, prompt } = await this.#target(actor, asked)
    return this.#enqueue(actor, target, {
      kind: JobKind.AiMask,
      join: { mode: asked.mode, strength: asked.strength },
      settings: { model: modelName(asked.model), prompt },
    })
  }

  /** Queues a preview of what the clicks select, which changes nothing; its result names the render the page shows. */
  async queuePreview(
    actor: Actor,
    request: ClickSelectTarget,
  ): Promise<JobView> {
    const asked = checkedTarget(request)
    const { target, prompt } = await this.#target(actor, asked)
    return this.#enqueue(actor, target, {
      kind: JobKind.AiMaskPreview,
      settings: { model: modelName(asked.model), prompt },
    })
  }

  /** A pixel layer's own pixels as an RGBA PNG, and where they start in the layer's coordinates, for the browser to select on. */
  async layerPicture(
    actor: Actor,
    documentId: string,
    layerId: string,
  ): Promise<LayerPicture> {
    const { mattes } = this.#deps
    const target = await mattes.target(actor, documentId, layerId, layerId)
    const { left, top } = target.raster
    return { picture: await mattes.picture(target), left, top }
  }

  /** Adds what the browser selected, a one-channel PNG of the layer's pixels' size, to the step's mask. */
  async addMatte(
    actor: Actor,
    request: ClickSelectRequest,
    png: Uint8Array,
  ): Promise<DocumentView> {
    const asked = checkedRequest(request)
    const { mattes } = this.#deps
    const { target } = await this.#target(actor, asked)
    const greys = await mattes.greysOf(target, png)
    return mattes.apply(
      actor,
      target,
      greys,
      { mode: asked.mode, strength: asked.strength },
      CLICK_SELECT_IMAGE,
    )
  }

  /** The checked target, and the prompt moved from the layer's coordinates to its pixels, which must lie on them. */
  async #target(
    actor: Actor,
    asked: ReturnType<typeof checkedTarget>,
  ): Promise<{ target: MaskPartTarget; prompt: ClickPrompt }> {
    const target = await this.#deps.mattes.target(
      actor,
      asked.documentId,
      asked.stepId,
      asked.fromId,
    )
    const { left, top, width, height } = target.raster
    const prompt = shiftedPrompt(asked.prompt, { x: -left, y: -top })
    if (!promptFits(prompt, width, height))
      throw new ValidationError(OFF_THE_LAYER)
    return { target, prompt }
  }

  async #enqueue(
    actor: Actor,
    target: MaskPartTarget,
    job: AiMaskJob,
  ): Promise<JobView> {
    const entry = this.#deps.registry.get(TOOL)
    const common = {
      documentId: target.record.id,
      stepId: target.step.id,
      fromId: target.from.id,
      tool: TOOL,
      settings: job.settings,
      batchKey: entry.batchKey(job.settings),
    }
    const payload: JobPayload =
      job.kind === JobKind.AiMask
        ? { ...common, kind: JobKind.AiMask, join: job.join }
        : { ...common, kind: JobKind.AiMaskPreview }
    const [queued] = await this.#deps.jobs.enqueue(actor, [
      {
        kind: job.kind,
        payload,
        pool: entry.summary.pool,
        groupKey: target.record.id,
        documentId: target.record.id,
      },
    ])
    if (queued === undefined) throw new Error('The Job was not queued.')
    return toView(queued)
  }
}
