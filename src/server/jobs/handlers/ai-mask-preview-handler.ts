import { createHash } from 'node:crypto'
import path from 'node:path'
import sharp from 'sharp'

import type { AiToolRegistry } from '../../ai/ai-tool-registry.ts'
import { actorForOwner } from '../../domain/system-actor.ts'
import type { Logger } from '../../http/logger.ts'
import type { MaskPartTarget } from '../../services/mask-part-placer.ts'
import type { MatteMasks } from '../../services/matte-masks.ts'
import { RenderKind } from '../../tools/render-store.ts'
import type { RenderStore } from '../../tools/render-store.ts'
import { withWorkDirectory } from '../../tools/work-directory.ts'
import { outcomeOfError } from '../job-failure.ts'
import { WrongJobKindError } from '../job-handler.ts'
import type { JobHandler, JobItem, JobReport } from '../job-handler.ts'
import { JobKind, JobState } from '../job-types.ts'
import type { JobPayload } from '../job-types.ts'
import { runAiBatch } from './ai-batch.ts'
import { errorDetail, groupByBatch } from './ai-mask-handler.ts'

const PROGRESS_AFTER_READING = 0.05

type PreviewPayload = Extract<JobPayload, { kind: JobKind.AiMaskPreview }>

export type AiMaskPreviewHandlerDependencies = {
  mattes: Pick<MatteMasks, 'target'>
  registry: AiToolRegistry
  renders: RenderStore
  workRoot: string
  logger: Logger
}

type Ready = {
  item: JobItem
  payload: PreviewPayload
  target: MaskPartTarget
  key: string
  input: string
  output: string
}

function payloadOf(item: JobItem): PreviewPayload {
  const { payload } = item.job
  if (payload.kind !== JobKind.AiMaskPreview)
    throw new WrongJobKindError(item.job)
  return payload
}

/** Names a preview by everything it is worked out from: the tool, its settings and the layer's pixels. */
function previewKey(payload: PreviewPayload, target: MaskPartTarget): string {
  const { data, width, height } = target.raster
  return createHash('sha256')
    .update(
      JSON.stringify({
        tool: payload.tool,
        settings: payload.settings,
        width,
        height,
      }),
    )
    .update(data)
    .digest('hex')
}

function done(key: string, target: MaskPartTarget): JobReport {
  const { width, height, left, top } = target.raster
  return {
    outcome: {
      state: JobState.Done,
      result: { kind: JobKind.AiMaskPreview, key, width, height, left, top },
    },
  }
}

/**
 * Works out an AI mask tool's matte of a pixel layer in the GPU worker
 * without changing the document, as the page asks for while the person
 * clicks (AI tools decision 13). The matte is kept in the render cache by a
 * key made of the tool, its settings and the layer's pixels, so the same
 * clicks on the same pixels are answered from the cache, and the page fetches
 * it as any other render of the document.
 */
export class AiMaskPreviewHandler implements JobHandler {
  readonly #deps: AiMaskPreviewHandlerDependencies

  constructor(deps: AiMaskPreviewHandlerDependencies) {
    this.#deps = deps
  }

  async run(items: ReadonlyArray<JobItem>): Promise<ReadonlyArray<JobReport>> {
    const reports = new Map<JobItem, JobReport>()
    await withWorkDirectory(this.#deps.workRoot, async (directory) => {
      const ready: Ready[] = []
      for (const item of items) {
        try {
          const prepared = await this.#prepare(item, directory)
          if ('outcome' in prepared) reports.set(item, prepared)
          else ready.push(prepared)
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

  async #prepare(item: JobItem, directory: string): Promise<Ready | JobReport> {
    const payload = payloadOf(item)
    const target = await this.#deps.mattes.target(
      actorForOwner(item.job.ownerId),
      payload.documentId,
      payload.stepId,
      payload.fromId,
    )
    const key = previewKey(payload, target)
    if (
      (await this.#deps.renders.find(RenderKind.MaskPreview, key)) !== undefined
    )
      return done(key, target)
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
      key,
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
        reports.set(entry.item, await this.#keep(entry))
      } catch (error) {
        reports.set(entry.item, this.#failed([entry.item], error))
      }
    }
  }

  /** Keeps the matte losslessly in the render cache, as greys the size of the layer's pixels. */
  async #keep(entry: Ready): Promise<JobReport> {
    if (entry.item.context.signal.aborted)
      return { outcome: { state: JobState.Cancelled } }
    const { renders } = this.#deps
    const { width, height } = entry.target.raster
    const reserved = await renders.reserve(RenderKind.MaskPreview, entry.key)
    try {
      await sharp(entry.output)
        .extractChannel(0)
        .toColourspace('b-w')
        .webp({ lossless: true })
        .toFile(reserved.partial)
      await renders.commit(reserved, { width, height })
    } catch (error) {
      await renders.discard(reserved)
      throw error
    }
    return done(entry.key, entry.target)
  }

  #failed(items: ReadonlyArray<JobItem>, error: unknown): JobReport {
    const outcome = outcomeOfError(error)
    if (outcome.state === JobState.Failed)
      this.#deps.logger.error('An AI mask preview Job failed', {
        jobIds: items.map((item) => item.job.id).join(','),
        detail: errorDetail(error),
      })
    return { outcome }
  }
}
