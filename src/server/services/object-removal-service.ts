import { AiToolId } from '@/features/ai/ai-tools'
import type { ObjectRemovalSettings } from '@/features/ai/ai-tools'
import { ObjectRemovalRequestSchema } from '@/features/ai/object-removal'
import type { ObjectRemovalRequest } from '@/features/ai/object-removal'
import type { DocumentView } from '@/features/documents/document'
import {
  defaultInpaintModel,
  findInpaintModel,
} from '@/lib/ai/inpaint-catalogue'
import type { InpaintModel } from '@/lib/ai/inpaint-catalogue'
import type { AiToolRegistry } from '../ai/ai-tool-registry.ts'
import type { Actor } from '../domain/actor.ts'
import { ValidationError } from '../errors.ts'
import { JobKind } from '../jobs/job-types.ts'
import { toView } from './job-service.ts'
import type { JobService, JobView } from './job-service.ts'
import { OBJECT_REMOVAL_FILL } from './layer-fill-tools.ts'
import type { LayerFills } from './layer-fills.ts'
import { writtenIssueMessage } from '../../lib/zod-issue-message.ts'

const TOOL: AiToolId.ObjectRemoval = AiToolId.ObjectRemoval
const INVALID = 'That request is not valid.'

/** A pixel layer's own pixels, and where they start in the layer's coordinates. */
export interface FillPicture {
  picture: Uint8Array
  left: number
  top: number
}

export interface ObjectRemovalServiceDeps {
  fills: LayerFills
  registry: AiToolRegistry
  jobs: JobService
}

function checkedRequest(request: ObjectRemovalRequest) {
  const result = ObjectRemovalRequestSchema.safeParse(request)
  if (result.success) return result.data
  throw new ValidationError(writtenIssueMessage(result.error, INVALID))
}

/** The model asked for, or the catalogue's first. */
export function objectRemovalModel(asked: string | undefined): InpaintModel {
  if (asked === undefined) return defaultInpaintModel(TOOL)
  const model = findInpaintModel(TOOL, asked)
  if (model === undefined)
    throw new ValidationError(
      `There is no model "${asked}" for Object removal.`,
    )
  return model
}

/**
 * Object removal (AI tools decisions 16 to 20), for the website and the
 * command line alike. Apply queues a GPU Job that fills the area painted on a
 * pixel layer and adds the fill as a new pixel layer above it; the website's
 * Browser switch fills it in the browser instead, from the layer's pixels
 * given here, and hands the fill back to be added the same way.
 */
export class ObjectRemovalService {
  readonly #deps: ObjectRemovalServiceDeps

  constructor(deps: ObjectRemovalServiceDeps) {
    this.#deps = deps
  }

  /** Queues the Job that fills the area and adds the new layer, as `document step remove-object` and Apply do; `mask` is an area image the size of the layer's pixels, as the command line may give. */
  async queue(
    actor: Actor,
    request: ObjectRemovalRequest,
    mask?: Uint8Array,
  ): Promise<JobView> {
    const asked = checkedRequest(request)
    const model = objectRemovalModel(asked.model)
    const { fills, registry, jobs } = this.#deps
    const target = await fills.target(actor, asked.documentId, asked.layerId)
    const settings: ObjectRemovalSettings = {
      model: model.name,
      area: await fills.storedArea(target, asked.area, {
        nothing: OBJECT_REMOVAL_FILL.nothing,
        mask,
      }),
    }
    const entry = registry.get(TOOL)
    const [queued] = await jobs.enqueue(actor, [
      {
        kind: JobKind.AiLayer,
        payload: {
          kind: JobKind.AiLayer,
          documentId: target.record.id,
          layerId: target.layer.id,
          tool: TOOL,
          settings,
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

  /** A pixel layer's own pixels as an RGBA PNG, and where they start in the layer's coordinates, for the browser to fill. */
  async layerPicture(
    actor: Actor,
    documentId: string,
    layerId: string,
  ): Promise<FillPicture> {
    const { fills } = this.#deps
    const target = await fills.target(actor, documentId, layerId)
    const { left, top } = target.raster
    return { picture: await fills.picture(target), left, top }
  }

  /** Adds what the browser filled, an RGBA PNG of the crop around the area, as a new pixel layer above the layer. */
  async addFill(
    actor: Actor,
    request: ObjectRemovalRequest,
    png: Uint8Array,
  ): Promise<DocumentView> {
    const asked = checkedRequest(request)
    const model = objectRemovalModel(asked.model)
    const { fills } = this.#deps
    const target = await fills.target(actor, asked.documentId, asked.layerId)
    const { nothing, names } = OBJECT_REMOVAL_FILL
    const area = await fills.storedArea(target, asked.area, { nothing })
    const crop = await fills.crop(target, area, model.input, nothing)
    const { document } = await fills.apply(
      actor,
      target,
      await fills.fillOf(png, crop),
      names,
    )
    return document
  }
}
