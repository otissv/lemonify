import { AI_TOOLS } from '@/features/ai/ai-tools'
import { MASK_TOOL_IMAGES } from '@/features/ai/mask-tool-images'
import { OnnxMaskRequestSchema } from '@/features/ai/onnx-mask'
import type { OnnxMaskRequest, OnnxMaskToolId } from '@/features/ai/onnx-mask'
import type { DocumentView } from '@/features/documents/document'
import {
  OnnxRunsOn,
  defaultOnnxModel,
  findOnnxModel,
  onnxModelsFor,
} from '@/lib/ai/onnx-catalogue'
import type { AiToolRegistry } from '../ai/ai-tool-registry.ts'
import type { Actor } from '../domain/actor.ts'
import { ValidationError } from '../errors.ts'
import { JobKind } from '../jobs/job-types.ts'
import { toView } from './job-service.ts'
import type { JobService } from './job-service.ts'
import type { JobView } from '@/features/jobs/job-view'
import type { MatteMasks } from './matte-masks.ts'
import { writtenIssueMessage } from '../../lib/zod-issue-message.ts'

export interface OnnxMaskServiceDeps {
  mattes: MatteMasks
  registry: AiToolRegistry
  jobs: JobService
}

function checked(request: OnnxMaskRequest) {
  const parsed = OnnxMaskRequestSchema.safeParse(request)
  if (parsed.success) return parsed.data
  throw new ValidationError(
    writtenIssueMessage(parsed.error, 'That request is not valid.'),
  )
}

function modelName(tool: OnnxMaskToolId, asked: string | undefined): string {
  if (asked === undefined) return defaultOnnxModel(tool, OnnxRunsOn.Server).name
  if (findOnnxModel(tool, asked, OnnxRunsOn.Server) === undefined)
    throw new ValidationError(
      `There is no model "${asked}" for ${AI_TOOLS[tool].label}.`,
    )
  return asked
}

/**
 * The mask tools on the ONNX engine, Remove background, Depth map, Sky
 * selection and Person selection (AI tools decisions 1, 4, 5, 7, 21 to 23,
 * 31 to 33 and 46 to 48), for the website and the command
 * line alike. On the server, the tool's plane is worked out by a GPU Job,
 * which adds it to the step's mask when it finishes; the website's Browser
 * switch works it out in the browser instead, from the layer's pixels given
 * here, and hands it back to be added the same way.
 */
export class OnnxMaskService {
  readonly #deps: OnnxMaskServiceDeps

  constructor(deps: OnnxMaskServiceDeps) {
    this.#deps = deps
  }

  /** Queues the Job that works the plane out on the server and adds it to the mask. */
  async queue(actor: Actor, request: OnnxMaskRequest): Promise<JobView> {
    const asked = checked(request)
    const model = modelName(asked.tool, asked.model)
    const { mattes, registry, jobs } = this.#deps
    const target = await mattes.target(
      actor,
      asked.documentId,
      asked.stepId,
      asked.fromId,
    )
    const entry = registry.get(asked.tool)
    const settings = { model }
    const [queued] = await jobs.enqueue(actor, [
      {
        kind: JobKind.AiMask,
        payload: {
          kind: JobKind.AiMask,
          documentId: target.record.id,
          stepId: target.step.id,
          fromId: target.from.id,
          tool: asked.tool,
          settings,
          join: { mode: asked.mode, strength: asked.strength },
          batchKey: entry.batchKey(settings),
        },
        pool: entry.summary.pool,
        groupKey: target.record.id,
        documentId: target.record.id,
      },
    ])
    if (queued === undefined) throw new Error('The Job was not queued.')
    return toView(queued)
  }

  /** A pixel layer's own pixels as an RGBA PNG, for the browser to work the plane out from. */
  async layerPicture(
    actor: Actor,
    documentId: string,
    layerId: string,
  ): Promise<Uint8Array> {
    const { mattes } = this.#deps
    const target = await mattes.target(actor, documentId, layerId, layerId)
    return mattes.picture(target)
  }

  /** Adds a plane worked out in the browser, a one-channel PNG of the layer's pixels' size, to the step's mask; a tool with no browser model, such as Person selection (decision 48), refuses it. */
  async addMatte(
    actor: Actor,
    request: OnnxMaskRequest,
    png: Uint8Array,
  ): Promise<DocumentView> {
    const asked = checked(request)
    if (onnxModelsFor(asked.tool, OnnxRunsOn.Browser).length === 0)
      throw new ValidationError(
        `${AI_TOOLS[asked.tool].label} runs only on the server.`,
      )
    const { mattes } = this.#deps
    const target = await mattes.target(
      actor,
      asked.documentId,
      asked.stepId,
      asked.fromId,
    )
    const greys = await mattes.greysOf(target, png)
    return mattes.apply(
      actor,
      target,
      greys,
      { mode: asked.mode, strength: asked.strength },
      MASK_TOOL_IMAGES[asked.tool],
    )
  }
}
