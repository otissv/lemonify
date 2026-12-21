import { readFile } from 'node:fs/promises'
import path from 'node:path'
import sharp from 'sharp'

import { findInpaintModel } from '@/lib/ai/inpaint-catalogue'
import { AiEngineError } from '../../ai/ai-engine.ts'
import type { AiToolRegistry } from '../../ai/ai-tool-registry.ts'
import { actorForOwner } from '../../domain/system-actor.ts'
import type { Logger } from '../../http/logger.ts'
import type { FillTarget, ObjectFills } from '../../services/object-fills.ts'
import { withWorkDirectory } from '../../tools/work-directory.ts'
import { outcomeOfError } from '../job-failure.ts'
import { WrongJobKindError } from '../job-handler.ts'
import type { JobHandler, JobItem, JobReport } from '../job-handler.ts'
import { JobKind, JobState } from '../job-types.ts'
import type { JobPayload } from '../job-types.ts'
import { runAiBatch } from './ai-batch.ts'
import { errorDetail, groupByBatch } from './ai-mask-handler.ts'

const PROGRESS_AFTER_READING = 0.05

type AiLayerPayload = Extract<JobPayload, { kind: JobKind.AiLayer }>

export type AiLayerHandlerDependencies = {
  fills: ObjectFills
  registry: AiToolRegistry
  workRoot: string
  logger: Logger
}

type Ready = {
  item: JobItem
  payload: AiLayerPayload
  target: FillTarget
  input: string
  output: string
}

function payloadOf(item: JobItem): AiLayerPayload {
  const { payload } = item.job
  if (payload.kind !== JobKind.AiLayer) throw new WrongJobKindError(item.job)
  return payload
}

/**
 * Runs an AI tool whose output is a new pixel layer (AI tools decision 19)
 * in the GPU worker: the pixel layer's own pixels go to the tool's engine,
 * and what it fills is added as a new pixel layer above it, as the Job's
 * owner. Jobs that share a batch key arrive together and go to the engine as
 * one batch, so the model loads once.
 */
export class AiLayerHandler implements JobHandler {
  readonly #deps: AiLayerHandlerDependencies

  constructor(deps: AiLayerHandlerDependencies) {
    this.#deps = deps
  }

  async run(items: ReadonlyArray<JobItem>): Promise<ReadonlyArray<JobReport>> {
    const reports = new Map<JobItem, JobReport>()
    await withWorkDirectory(this.#deps.workRoot, async (directory) => {
      const ready: Ready[] = []
      for (const item of items) {
        try {
          ready.push(await this.#prepare(item, directory))
        } catch (error) {
          reports.set(item, this.#failed([item], error))
        }
      }
      for (const group of groupByBatch(ready))
        await this.#runGroup(group, reports)
    })
    return items.map(
      (item) => reports.get(item) ?? { outcome: { state: JobState.Cancelled } },
    )
  }

  async #prepare(item: JobItem, directory: string): Promise<Ready> {
    const payload = payloadOf(item)
    const { fills } = this.#deps
    const target = await fills.target(
      actorForOwner(item.job.ownerId),
      payload.documentId,
      payload.layerId,
    )
    const input = path.join(directory, `in-${item.job.id}.png`)
    await sharp(await fills.picture(target)).toFile(input)
    item.context.setProgress(PROGRESS_AFTER_READING)
    return {
      item,
      payload,
      target,
      input,
      output: path.join(directory, `out-${item.job.id}.png`),
    }
  }

  async #runGroup(
    group: ReadonlyArray<Ready>,
    reports: Map<JobItem, JobReport>,
  ): Promise<void> {
    const [first] = group
    if (first === undefined) return
    try {
      await runAiBatch(
        this.#deps.registry,
        first.payload.tool,
        first.payload.settings,
        group.map(({ item, input, output }) => ({ item, input, output })),
      )
    } catch (error) {
      const report = this.#failed(
        group.map(({ item }) => item),
        error,
      )
      for (const { item } of group) reports.set(item, report)
      return
    }
    for (const entry of group) {
      try {
        reports.set(entry.item, await this.#record(entry))
      } catch (error) {
        reports.set(entry.item, this.#failed([entry.item], error))
      }
    }
  }

  /** The report for Jobs that stopped on an error; a failure, not a cancel, is logged with its detail, which the User does not see. */
  #failed(items: ReadonlyArray<JobItem>, error: unknown): JobReport {
    const outcome = outcomeOfError(error)
    if (outcome.state === JobState.Failed)
      this.#deps.logger.error('An AI layer Job failed', {
        jobIds: items.map((item) => item.job.id).join(','),
        detail: errorDetail(error),
      })
    return { outcome }
  }

  async #record(entry: Ready): Promise<JobReport> {
    const { item, payload, target, output } = entry
    if (item.context.signal.aborted)
      return { outcome: { state: JobState.Cancelled } }
    const model = findInpaintModel(payload.tool, payload.settings.model)
    if (model === undefined)
      throw new AiEngineError(
        `There is no inpainting model "${payload.settings.model}".`,
      )
    const { fills } = this.#deps
    const crop = await fills.crop(target, payload.settings.area, model)
    const fill = await fills.fillOf(await readFile(output), crop)
    const { document, layerId } = await fills.apply(
      actorForOwner(item.job.ownerId),
      target,
      fill,
    )
    return {
      outcome: {
        state: JobState.Done,
        result: {
          kind: JobKind.AiLayer,
          documentId: document.id,
          revision: document.revision,
          layerId,
        },
      },
    }
  }
}
