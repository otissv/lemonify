import { readFile } from 'node:fs/promises'
import path from 'node:path'
import sharp from 'sharp'

import { MASK_TOOL_IMAGES } from '@/features/ai/mask-tool-images'

import { AiEngineError } from '../../ai/ai-engine.ts'
import type { AiToolRegistry } from '../../ai/ai-tool-registry.ts'
import { actorForOwner } from '../../domain/system-actor.ts'
import type { Logger } from '../../http/logger.ts'
import type { MaskPartTarget } from '../../services/mask-part-placer.ts'
import type { MatteMasks } from '../../services/matte-masks.ts'
import { withWorkDirectory } from '../../tools/work-directory.ts'
import { outcomeOfError } from '../job-failure.ts'
import { WrongJobKindError } from '../job-handler.ts'
import type { JobHandler, JobItem, JobReport } from '../job-handler.ts'
import { JobKind, JobState } from '../job-types.ts'
import type { JobPayload } from '../job-types.ts'
import { runAiBatch } from './ai-batch.ts'

const PROGRESS_AFTER_READING = 0.05

type AiMaskPayload = Extract<JobPayload, { kind: JobKind.AiMask }>

export type AiMaskHandlerDependencies = {
  mattes: MatteMasks
  registry: AiToolRegistry
  workRoot: string
  logger: Logger
}

type Ready = {
  item: JobItem
  payload: AiMaskPayload
  target: MaskPartTarget
  input: string
  output: string
}

function payloadOf(item: JobItem): AiMaskPayload {
  const { payload } = item.job
  if (payload.kind !== JobKind.AiMask) throw new WrongJobKindError(item.job)
  return payload
}

/**
 * Runs an AI mask tool (AI tools decision 5) in the GPU worker: the pixel
 * layer's own pixels go to the tool's engine, and its matte is added to the
 * step's mask as an image part, as the Job's owner. Jobs that share a batch
 * key arrive together and go to the engine as one batch, so the model loads
 * once.
 */
export class AiMaskHandler implements JobHandler {
  readonly #deps: AiMaskHandlerDependencies

  constructor(deps: AiMaskHandlerDependencies) {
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
    const target = await this.#deps.mattes.target(
      actorForOwner(item.job.ownerId),
      payload.documentId,
      payload.stepId,
      payload.fromId,
    )
    const { data, width, height } = target.raster
    const input = path.join(directory, `in-${item.job.id}.png`)
    await sharp(data, { raw: { width, height, channels: 4 } })
      .png()
      .toFile(input)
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
      this.#deps.logger.error('An AI mask Job failed', {
        jobIds: items.map((item) => item.job.id).join(','),
        detail: errorDetail(error),
      })
    return { outcome }
  }

  async #record(entry: Ready): Promise<JobReport> {
    const { item, payload, target, output } = entry
    if (item.context.signal.aborted)
      return { outcome: { state: JobState.Cancelled } }
    const { mattes } = this.#deps
    const actor = actorForOwner(item.job.ownerId)
    const greys = await mattes.greysOf(target, await readFile(output))
    const document = await mattes.apply(
      actor,
      target,
      greys,
      payload.join,
      MASK_TOOL_IMAGES[payload.tool],
    )
    return {
      outcome: {
        state: JobState.Done,
        result: {
          kind: JobKind.AiMask,
          documentId: document.id,
          revision: document.revision,
        },
      },
    }
  }
}

/** What went wrong, for the log only. */
export function errorDetail(error: unknown): string {
  if (error instanceof AiEngineError && error.detail !== undefined)
    return error.detail
  if (!(error instanceof Error)) return String(error)
  const cause = error.cause instanceof Error ? ` (${error.cause.message})` : ''
  return `${error.message}${cause}`
}

/** Jobs that share a batch key, together, so each group runs as one batch. */
export function groupByBatch<Entry extends { payload: { batchKey: string } }>(
  ready: ReadonlyArray<Entry>,
): Entry[][] {
  const groups = new Map<string, Entry[]>()
  for (const entry of ready) {
    const group = groups.get(entry.payload.batchKey)
    if (group) group.push(entry)
    else groups.set(entry.payload.batchKey, [entry])
  }
  return [...groups.values()]
}
