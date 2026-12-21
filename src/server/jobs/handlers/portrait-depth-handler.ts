import { readFile } from 'node:fs/promises'
import path from 'node:path'

import type { AiToolRegistry } from '../../ai/ai-tool-registry.ts'
import { actorForOwner } from '../../domain/system-actor.ts'
import type { Logger } from '../../http/logger.ts'
import type { PortraitDepths } from '../../services/portrait-depths.ts'
import { withWorkDirectory } from '../../tools/work-directory.ts'
import { outcomeOfError } from '../job-failure.ts'
import { WrongJobKindError } from '../job-handler.ts'
import type { JobHandler, JobItem, JobReport } from '../job-handler.ts'
import { JobKind, JobState } from '../job-types.ts'
import type { JobPayload } from '../job-types.ts'
import { runAiBatch } from './ai-batch.ts'
import { errorDetail, groupByBatch } from './ai-mask-handler.ts'

const PROGRESS_AFTER_DRAWING = 0.05

type PortraitDepthPayload = Extract<JobPayload, { kind: JobKind.PortraitDepth }>

export type PortraitDepthHandlerDependencies = {
  depths: PortraitDepths
  registry: AiToolRegistry
  workRoot: string
  logger: Logger
}

type Ready = {
  item: JobItem
  payload: PortraitDepthPayload
  from: string
  input: string
  output: string
}

function payloadOf(item: JobItem): PortraitDepthPayload {
  const { payload } = item.job
  if (payload.kind !== JobKind.PortraitDepth)
    throw new WrongJobKindError(item.job)
  return payload
}

/**
 * Works out a Portrait focus step's depth in the GPU worker (AI tools
 * decisions 25 and 30): the picture before the step goes to the Depth map
 * model, and its depth is saved to the library and kept in the step, as the
 * Job's owner. Jobs that share a batch key go to the engine as one batch, so
 * the model loads once.
 */
export class PortraitDepthHandler implements JobHandler {
  readonly #deps: PortraitDepthHandlerDependencies

  constructor(deps: PortraitDepthHandlerDependencies) {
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
    const { depths } = this.#deps
    const target = await depths.target(
      actorForOwner(item.job.ownerId),
      payload.documentId,
      payload.stepId,
    )
    const input = path.join(directory, `in-${item.job.id}.png`)
    const from = await depths.renderBefore(target, input)
    item.context.setProgress(PROGRESS_AFTER_DRAWING)
    return {
      item,
      payload,
      from,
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
      this.#deps.logger.error('A Portrait focus depth Job failed', {
        jobIds: items.map((item) => item.job.id).join(','),
        detail: errorDetail(error),
      })
    return { outcome }
  }

  async #record(entry: Ready): Promise<JobReport> {
    const { item, payload, from, output } = entry
    if (item.context.signal.aborted)
      return { outcome: { state: JobState.Cancelled } }
    const document = await this.#deps.depths.save(
      actorForOwner(item.job.ownerId),
      { documentId: payload.documentId, stepId: payload.stepId, from },
      await readFile(output),
    )
    return {
      outcome: {
        state: JobState.Done,
        result: {
          kind: JobKind.PortraitDepth,
          documentId: document.id,
          revision: document.revision,
        },
      },
    }
  }
}
