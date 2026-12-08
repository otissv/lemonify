import { createReadStream } from 'node:fs'
import { stat } from 'node:fs/promises'

import sharp from 'sharp'

import { AiToolId } from '@/features/ai/ai-tools'
import {
  REMOVE_BACKGROUND_IMAGE,
  RemoveBackgroundRequestSchema,
} from '@/features/ai/remove-background'
import type { RemoveBackgroundRequest } from '@/features/ai/remove-background'
import type { DocumentView } from '@/features/documents/document'
import {
  OnnxRunsOn,
  defaultOnnxModel,
  findOnnxModel,
} from '@/lib/ai/onnx-catalogue'
import type { OnnxModel } from '@/lib/ai/onnx-catalogue'
import type { AiToolRegistry } from '../ai/ai-tool-registry.ts'
import type { Actor } from '../domain/actor.ts'
import { NotFoundError, ValidationError } from '../errors.ts'
import type { StreamedFile } from '../http/stream-response.ts'
import { JobKind } from '../jobs/job-types.ts'
import { toView } from './job-service.ts'
import type { JobService, JobView } from './job-service.ts'
import type { MatteMasks } from './matte-masks.ts'
import { pixelLayerIn } from '../painting/layer-pixels-reader.ts'

const TOOL = AiToolId.RemoveBackground

export interface RemoveBackgroundServiceDeps {
  mattes: MatteMasks
  registry: AiToolRegistry
  jobs: JobService
  /** Downloads a model unless it is kept with its pinned fingerprint, and gives its file. */
  installModel: (model: OnnxModel) => Promise<string>
}

function checked(request: RemoveBackgroundRequest) {
  const parsed = RemoveBackgroundRequestSchema.safeParse(request)
  if (parsed.success) return parsed.data
  throw new ValidationError(
    parsed.error.issues[0]?.message ?? 'That request is not valid.',
  )
}

function modelName(asked: string | undefined): string {
  if (asked === undefined) return defaultOnnxModel(TOOL, OnnxRunsOn.Server).name
  if (findOnnxModel(TOOL, asked, OnnxRunsOn.Server) === undefined)
    throw new ValidationError(
      `There is no model "${asked}" for Remove background.`,
    )
  return asked
}

/**
 * Remove background (AI tools decisions 1, 4, 5 and 7), for the website and
 * the command line alike. On the server, the matte is worked out by a GPU
 * Job, which adds it to the step's mask when it finishes; the website's
 * Browser switch works it out in the browser instead, from the layer's
 * pixels given here, and hands the matte back to be added the same way.
 */
export class RemoveBackgroundService {
  readonly #deps: RemoveBackgroundServiceDeps

  constructor(deps: RemoveBackgroundServiceDeps) {
    this.#deps = deps
  }

  /** Queues the Job that works out the matte on the server and adds it to the mask. */
  async queue(
    actor: Actor,
    request: RemoveBackgroundRequest,
  ): Promise<JobView> {
    const asked = checked(request)
    const model = modelName(asked.model)
    const { mattes, registry, jobs } = this.#deps
    const target = await mattes.target(
      actor,
      asked.documentId,
      asked.stepId,
      asked.fromId,
    )
    const entry = registry.get(TOOL)
    const settings = { model }
    const [queued] = await jobs.enqueue(actor, [
      {
        kind: JobKind.AiMask,
        payload: {
          kind: JobKind.AiMask,
          documentId: target.record.id,
          stepId: target.step.id,
          fromId: target.from.id,
          tool: TOOL,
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

  /** A pixel layer's own pixels as an RGBA PNG, for the browser to work out the matte from. */
  async layerPicture(
    actor: Actor,
    documentId: string,
    layerId: string,
  ): Promise<Uint8Array> {
    const { mattes } = this.#deps
    const target = await mattes.target(actor, documentId, layerId, layerId)
    pixelLayerIn(target.record.pipeline, layerId)
    const { data, width, height } = target.raster
    return sharp(data, { raw: { width, height, channels: 4 } })
      .png()
      .toBuffer()
  }

  /** Adds a matte worked out in the browser, a one-channel PNG of the layer's pixels' size, to the step's mask. */
  async addMatte(
    actor: Actor,
    request: RemoveBackgroundRequest,
    png: Uint8Array,
  ): Promise<DocumentView> {
    const asked = checked(request)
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
      REMOVE_BACKGROUND_IMAGE,
    )
  }

  /**
   * The model the browser runs (decision 11), from the server's copy checked
   * against its pinned fingerprint, so the browser fetches it from this site
   * rather than from where it is published.
   */
  async browserModel(name: string): Promise<StreamedFile> {
    const model = findOnnxModel(TOOL, name, OnnxRunsOn.Browser)
    if (model === undefined)
      throw new NotFoundError(`There is no model "${name}" for the browser.`)
    const file = await this.#deps.installModel(model)
    const { size } = await stat(file)
    return {
      stream: createReadStream(file),
      mediaType: 'application/octet-stream',
      bytes: size,
      immutable: true,
    }
  }
}
