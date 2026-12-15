import { AI_TOOLS, AiToolId } from '@/features/ai/ai-tools'
import type { GenerativeFillSettings } from '@/features/ai/ai-tools'
import {
  GenerativeFillRequestSchema,
  randomSeed,
} from '@/features/ai/generative-fill'
import type { GenerativeFillRequest } from '@/features/ai/generative-fill'
import {
  defaultGenerativeFillModel,
  findGenerativeFillModel,
} from '@/lib/ai/generative-fill-catalogue'
import type { GenerativeFillModel } from '@/lib/ai/generative-fill-catalogue'
import type { AiToolRegistry } from '../ai/ai-tool-registry.ts'
import type { Actor } from '../domain/actor.ts'
import { ValidationError } from '../errors.ts'
import { JobKind } from '../jobs/job-types.ts'
import { toView } from './job-service.ts'
import type { JobService, JobView } from './job-service.ts'
import { GENERATIVE_FILL } from './layer-fill-tools.ts'
import type { LayerFills } from './layer-fills.ts'
import { writtenIssueMessage } from '../../lib/zod-issue-message.ts'

const TOOL: AiToolId.GenerativeFill = AiToolId.GenerativeFill
const INVALID = 'That request is not valid.'

export interface GenerativeFillServiceDeps {
  fills: LayerFills
  registry: AiToolRegistry
  jobs: JobService
}

/** The queued Job, and the seed it fills with, which the person is shown and can give again. */
export interface QueuedFill {
  job: JobView
  seed: number
}

function checkedRequest(request: GenerativeFillRequest) {
  const result = GenerativeFillRequestSchema.safeParse(request)
  if (result.success) return result.data
  throw new ValidationError(writtenIssueMessage(result.error, INVALID))
}

/** The model asked for, or the catalogue's first. */
export function generativeFillModel(
  asked: string | undefined,
): GenerativeFillModel {
  if (asked === undefined) return defaultGenerativeFillModel()
  const model = findGenerativeFillModel(asked)
  if (model === undefined)
    throw new ValidationError(
      `There is no model "${asked}" for ${AI_TOOLS[TOOL].label}.`,
    )
  return model
}

/**
 * Generative fill (AI tools decisions 99 to 105), for the website and the
 * command line alike. Queue adds a GPU Job that paints what the prompt
 * describes into the area painted on a pixel layer, and adds the fill as a
 * new pixel layer above it. Without a seed, a new one is picked at random,
 * which is what "Try again" does (decision 104). Server only (decision 105).
 */
export class GenerativeFillService {
  readonly #deps: GenerativeFillServiceDeps

  constructor(deps: GenerativeFillServiceDeps) {
    this.#deps = deps
  }

  /** Queues the Job that fills the area and adds the new layer, as `document step generative-fill` and the website's Generate do; `mask` is an area image the size of the layer's pixels, as the command line may give. */
  async queue(
    actor: Actor,
    request: GenerativeFillRequest,
    mask?: Uint8Array,
  ): Promise<QueuedFill> {
    const asked = checkedRequest(request)
    const model = generativeFillModel(asked.model)
    const { fills, registry, jobs } = this.#deps
    const target = await fills.target(actor, asked.documentId, asked.layerId)
    const settings: GenerativeFillSettings = {
      model: model.name,
      area: await fills.storedArea(target, asked.area, {
        nothing: GENERATIVE_FILL.nothing,
        mask,
      }),
      prompt: asked.prompt,
      seed: asked.seed ?? randomSeed(),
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
    return { job: toView(queued), seed: settings.seed }
  }
}
