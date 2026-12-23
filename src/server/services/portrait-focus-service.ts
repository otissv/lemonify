import { AiToolId } from '@/features/ai/ai-tools'
import type { DocumentView } from '@/features/documents/document'
import { childSteps } from '@/features/pipeline/pipeline'
import {
  DEFAULT_PORTRAIT_FOCUS_SETTINGS,
  PortraitDepthSchema,
  PortraitFocusSettingsSchema,
  createPortraitFocusStep,
} from '@/features/portrait-focus/portrait-focus'
import {
  PortraitDepthRequestSchema,
  PortraitDepthSaveSchema,
  PortraitFocusAddSchema,
  PortraitFocusAtSchema,
} from '@/features/portrait-focus/portrait-focus-requests'
import type {
  PortraitDepthRequest,
  PortraitDepthSave,
  PortraitFocusAdd,
  PortraitFocusAt,
} from '@/features/portrait-focus/portrait-focus-requests'
import {
  OnnxRunsOn,
  defaultOnnxModel,
  findOnnxModel,
} from '@/lib/ai/onnx-catalogue'
import type { z } from 'zod'
import { writtenIssueMessage } from '../../lib/zod-issue-message.ts'

import type { AiToolRegistry } from '../ai/ai-tool-registry.ts'
import type { Actor } from '../domain/actor.ts'
import { ValidationError } from '../errors.ts'
import { JobKind } from '../jobs/job-types.ts'
import type { DocumentService } from './document-service.ts'
import { toView } from './job-service.ts'
import type { JobService } from './job-service.ts'
import type { JobView } from '@/features/jobs/job-view'
import type { PortraitDepths } from './portrait-depths.ts'

const NO_PLACE = 'There is no group or embedded document layer with that id.'
const DepthDigestSchema = PortraitDepthSchema.shape.digest

export interface PortraitFocusServiceDeps {
  depths: PortraitDepths
  documents: Pick<DocumentService, 'get' | 'change'>
  registry: AiToolRegistry
  jobs: JobService
}

function checked<Schema extends z.ZodType>(
  schema: Schema,
  value: unknown,
): z.output<Schema> {
  const parsed = schema.safeParse(value)
  if (parsed.success) return parsed.data
  throw new ValidationError(
    writtenIssueMessage(parsed.error, 'That request is not valid.'),
  )
}

function modelName(asked: string | undefined): string {
  const tool = AiToolId.DepthMap
  if (asked === undefined) return defaultOnnxModel(tool, OnnxRunsOn.Server).name
  if (findOnnxModel(tool, asked, OnnxRunsOn.Server) === undefined)
    throw new ValidationError(`There is no model "${asked}" for Depth map.`)
  return asked
}

/**
 * Portrait focus (AI tools decisions 25 to 30), for the website and the
 * command line alike: a step that blurs the picture before it more the
 * farther each pixel is from the focus, by a depth worked out once with the
 * Depth map model, on the server's GPU or in the browser, and kept in the
 * step. The model runs only when the step is added or the person asks to
 * work the depth out again; previews and exports read the saved depth.
 */
export class PortraitFocusService {
  readonly #deps: PortraitFocusServiceDeps

  constructor(deps: PortraitFocusServiceDeps) {
    this.#deps = deps
  }

  /** Adds a Portrait focus step with no depth yet, and gives its id; working its depth out is asked for next, on the server or in the browser. */
  async add(
    actor: Actor,
    request: PortraitFocusAdd,
  ): Promise<{ document: DocumentView; stepId: string }> {
    const asked = checked(PortraitFocusAddSchema, request)
    const { documents } = this.#deps
    const current = await documents.get(actor, asked.documentId)
    const siblings = childSteps(current.pipeline, asked.parentId)
    if (siblings === undefined) throw new ValidationError(NO_PLACE)
    const settings = checked(PortraitFocusSettingsSchema, {
      ...DEFAULT_PORTRAIT_FOCUS_SETTINGS,
      ...asked.settings,
    })
    const step = createPortraitFocusStep(settings)
    const document = await documents.change(
      actor,
      current.id,
      current.revision,
      {
        type: 'add-step',
        step,
        index: asked.index ?? siblings.length,
        ...(asked.parentId === undefined ? {} : { parentId: asked.parentId }),
      },
    )
    return { document, stepId: step.id }
  }

  /** Queues the Job that works the step's depth out on the server's GPU, for a new step and for Work out again alike. */
  async queueDepth(
    actor: Actor,
    request: PortraitDepthRequest,
  ): Promise<JobView> {
    const asked = checked(PortraitDepthRequestSchema, request)
    const model = modelName(asked.model)
    const { depths, registry, jobs } = this.#deps
    const { record, step } = await depths.target(
      actor,
      asked.documentId,
      asked.stepId,
    )
    const entry = registry.get(AiToolId.DepthMap)
    const settings = { model }
    const [queued] = await jobs.enqueue(actor, [
      {
        kind: JobKind.PortraitDepth,
        payload: {
          kind: JobKind.PortraitDepth,
          documentId: record.id,
          stepId: step.id,
          tool: AiToolId.DepthMap,
          settings,
          batchKey: entry.batchKey(settings),
        },
        pool: entry.summary.pool,
        groupKey: record.id,
        documentId: record.id,
      },
    ])
    if (queued === undefined) throw new Error('The Job was not queued.')
    return toView(queued)
  }

  /** The picture before the step as a PNG and its render key, for the browser to work the depth out from. */
  pictureBefore(
    actor: Actor,
    documentId: string,
    stepId: string,
  ): Promise<{ png: Uint8Array; from: string }> {
    return this.#deps.depths.pictureBefore(actor, documentId, stepId)
  }

  /** Saves a depth the browser worked out, as the server's Job would. */
  saveDepth(
    actor: Actor,
    request: PortraitDepthSave,
    png: Uint8Array,
  ): Promise<DocumentView> {
    const asked = checked(PortraitDepthSaveSchema, request)
    return this.#deps.depths.save(actor, asked, png)
  }

  /** One of the actor's depths as a grey PNG, by its digest (AI tools decision 40); another User's is never found. */
  depthPicture(actor: Actor, digest: string): Promise<Uint8Array> {
    const asked = checked(DepthDigestSchema, digest)
    return this.#deps.depths.ownedPicture(actor, asked)
  }

  /** Sets the focus to the depth at a point of the canvas: a click on the canvas, or the CLI's `--focus-at`. */
  async focusAt(actor: Actor, request: PortraitFocusAt): Promise<DocumentView> {
    const asked = checked(PortraitFocusAtSchema, request)
    const { depths } = this.#deps
    const focus = await depths.depthAt(actor, asked)
    return depths.change(actor, asked.documentId, asked.stepId, (step) => ({
      type: 'set-portrait-focus',
      stepId: step.id,
      settings: { ...step.settings, focus },
    }))
  }
}
