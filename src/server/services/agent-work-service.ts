import { z } from 'zod'

import {
  ExportFormat,
  ExportSettingsSchema,
  defaultExportOptions,
} from '@/features/export/export-settings'
import type { JobView } from '@/features/jobs/job-view'
import { PipelineStepKind, findStep } from '@/features/pipeline/pipeline'
import type { ResultView } from '@/features/results/result'
import { RunState } from '@/features/workflows/workflow-run'
import type { RunView } from '@/features/workflows/workflow-run'

import type { Actor } from '../domain/actor.ts'
import { sleep } from '../domain/sleep.ts'
import { checkedInput } from './checked-input.ts'
import type { JobService } from './job-service.ts'
import type { DocumentService } from './document-service.ts'
import type { OnnxMaskService } from './onnx-mask-service.ts'
import type { PortraitFocusService } from './portrait-focus-service.ts'
import type { RenderService } from './render-service.ts'
import { toResultView } from './result-service.ts'
import type { ResultService } from './result-service.ts'
import type { RunOutput, WorkflowService } from './workflow-service.ts'

/** How long an agent's request waits for work to end before it says how far it is; well under the time an app gives a request. */
export const WORK_WAIT_MS = 25_000
const RUN_CHECK_MS = 1000

const BAD_EXPORT = 'Say which document to export, and how.'
const BAD_STEP = 'Say which document, and which AI step of it.'
const BAD_RUN = 'Say which workflow to run.'

const id = z.string().min(1)

const agentExportSchema = z.strictObject({
  documentId: id,
  format: z.enum(ExportFormat).default(ExportFormat.Original),
  /** The format's own options; those left out keep their usual values. */
  options: ExportSettingsSchema.shape.options.default({}),
  keepMetadata: z.boolean().default(false),
  width: z.number().int().positive().optional(),
})

const agentAiStepSchema = z.strictObject({ documentId: id, stepId: id })

const agentRunSchema = z.strictObject({
  workflowId: id,
  imageIds: z.array(id).min(1).optional(),
})

/** Work an agent asked for, as far as it is, with what it made once done. */
export type AgentJob = Pick<
  JobView,
  'id' | 'kind' | 'state' | 'progress' | 'error'
> & { result?: ResultView }

export type AgentRun = { run: RunView; outputs: RunOutput[] }

type AgentWorkServiceDependencies = {
  renders: Pick<RenderService, 'requestExport' | 'requestAiStep'>
  documents: Pick<DocumentService, 'get'>
  masks: Pick<OnnxMaskService, 'queue'>
  focus: Pick<PortraitFocusService, 'queueDepth'>
  jobs: Pick<JobService, 'waitUpTo' | 'cancel'>
  workflows: Pick<
    WorkflowService,
    'run' | 'getRun' | 'runOutputs' | 'cancelRun'
  >
  results: Pick<ResultService, 'get'>
  waitMs?: number
  runCheckMs?: number
}

/**
 * Work that takes a while, for agents: each call starts it or asks after it,
 * waits a little, and answers with how far it is (decision 18 of the API
 * design), so an agent need not ask again and again.
 */
export class AgentWorkService {
  readonly #deps: AgentWorkServiceDependencies

  constructor(deps: AgentWorkServiceDependencies) {
    this.#deps = deps
  }

  async export(
    actor: Actor,
    input: unknown,
    signal?: AbortSignal,
  ): Promise<AgentJob> {
    const asked = checkedInput(agentExportSchema, input, BAD_EXPORT)
    const { documentId, format, options, keepMetadata, width } = asked
    const job = await this.#deps.renders.requestExport(actor, documentId, {
      settings: {
        format,
        options: { ...defaultExportOptions(format), ...options },
        keepMetadata,
      },
      ...(width === undefined ? {} : { width }),
    })
    return this.checkJob(actor, job.id, signal)
  }

  /** Runs an AI step, or works out the depth of a Portrait focus step. */
  async runAiStep(
    actor: Actor,
    input: unknown,
    signal?: AbortSignal,
  ): Promise<AgentJob> {
    const asked = checkedInput(agentAiStepSchema, input, BAD_STEP)
    const { documentId, stepId } = asked
    const { documents, focus, renders } = this.#deps
    const { pipeline } = await documents.get(actor, documentId)
    const { kind } = findStep(pipeline, stepId)?.step ?? {}
    const job =
      kind === PipelineStepKind.PortraitFocus
        ? await focus.queueDepth(actor, asked)
        : await renders.requestAiStep(actor, documentId, stepId)
    return this.checkJob(actor, job.id, signal)
  }

  /** Has an AI model find something in a pixel layer, such as its subject, and adds it to a step's mask. */
  async addAiMask(
    actor: Actor,
    input: unknown,
    signal?: AbortSignal,
  ): Promise<AgentJob> {
    const job = await this.#deps.masks.queue(actor, input)
    return this.checkJob(actor, job.id, signal)
  }

  async checkJob(
    actor: Actor,
    jobId: string,
    signal?: AbortSignal,
  ): Promise<AgentJob> {
    const { jobs, waitMs = WORK_WAIT_MS } = this.#deps
    return this.#agentJob(
      actor,
      await jobs.waitUpTo(actor, jobId, waitMs, signal),
    )
  }

  async cancelJob(actor: Actor, jobId: string): Promise<AgentJob> {
    return this.#agentJob(actor, await this.#deps.jobs.cancel(actor, jobId))
  }

  async startRun(
    actor: Actor,
    input: unknown,
    signal?: AbortSignal,
  ): Promise<AgentRun> {
    const asked = checkedInput(agentRunSchema, input, BAD_RUN)
    const { workflowId, imageIds } = asked
    const run = await this.#deps.workflows.run(
      actor,
      workflowId,
      imageIds === undefined ? {} : { sourceIds: imageIds },
    )
    return this.checkRun(actor, run.id, signal)
  }

  async checkRun(
    actor: Actor,
    runId: string,
    signal?: AbortSignal,
  ): Promise<AgentRun> {
    const {
      workflows,
      waitMs = WORK_WAIT_MS,
      runCheckMs = RUN_CHECK_MS,
    } = this.#deps
    const timeout = AbortSignal.timeout(waitMs)
    const stop =
      signal === undefined ? timeout : AbortSignal.any([timeout, signal])
    let run = await workflows.getRun(actor, runId)
    while (run.state === RunState.Running && !stop.aborted) {
      await sleep(runCheckMs, stop)
      run = await workflows.getRun(actor, runId)
    }
    return { run, outputs: await workflows.runOutputs(actor, runId) }
  }

  async cancelRun(actor: Actor, runId: string): Promise<AgentRun> {
    const { workflows } = this.#deps
    const run = await workflows.cancelRun(actor, runId)
    return { run, outputs: await workflows.runOutputs(actor, runId) }
  }

  async #agentJob(actor: Actor, job: JobView): Promise<AgentJob> {
    const { kind, state, progress, error, result } = job
    const seen = { id: job.id, kind, state, progress, error }
    if (result === null || !('resultId' in result)) return seen
    const made = await this.#deps.results.get(actor, result.resultId)
    return { ...seen, result: toResultView(made) }
  }
}
