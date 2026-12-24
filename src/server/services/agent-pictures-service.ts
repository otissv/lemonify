import { z } from 'zod'

import type { JobView } from '@/features/jobs/job-view'

import type { Actor } from '../domain/actor.ts'
import { JobFailedError, UnavailableError, ValidationError } from '../errors.ts'
import { JobKind, JobState, isTerminal } from '../jobs/job-types.ts'
import { RenderKind } from '../tools/render-store.ts'
import { shrunkRender } from '../tools/small-picture.ts'
import type { SmallPicture } from '../tools/small-picture.ts'
import { checkedInput } from './checked-input.ts'
import type { JobService } from './job-service.ts'
import type { PreviewCopyService } from './preview-copy-service.ts'
import type { RenderService } from './render-service.ts'
import type { WorkflowService } from './workflow-service.ts'

/** How long an agent waits for a picture to be drawn before it is told to ask again. */
export const LOOK_WAIT_MS = 45_000
/** How often a picture is asked for when a newer request, such as the person's own tab, took its place. */
const TRIES = 3

const BAD_LOOK = 'Say what to look at: its kind and its id.'
const STILL_DRAWING =
  'The picture is still being drawn. Look again in a moment.'
const NOT_DRAWN = 'The picture could not be drawn.'
const NO_STEPS = 'That workflow has no steps to look at.'

const id = z.string().min(1)

export const LOOK_KINDS = ['document', 'workflow', 'image', 'result'] as const

const lookSchema = z.discriminatedUnion('kind', [
  z.strictObject({
    kind: z.literal('document'),
    id,
    stepId: id.optional(),
  }),
  z.strictObject({
    kind: z.literal('workflow'),
    id,
    stepId: id.optional(),
    imageId: id.optional(),
  }),
  z.strictObject({ kind: z.literal('image'), id }),
  z.strictObject({ kind: z.literal('result'), id }),
])

type Look = z.output<typeof lookSchema>
type LookAt<TKind extends Look['kind']> = Extract<Look, { kind: TKind }>

/** What an agent sees, and what it should know about it. */
export type SeenPicture = SmallPicture & {
  notes: {
    /** AI steps that were not run, so the picture stops before them. */
    aiStepsNotRun?: string[]
    problems?: Array<{ stepId: string; message: string }>
  }
}

type AgentPicturesServiceDependencies = {
  renders: Pick<
    RenderService,
    'requestPreview' | 'requestWorkflowPreview' | 'fetch' | 'fetchWorkflow'
  >
  jobs: Pick<JobService, 'waitUpTo'>
  copies: Pick<PreviewCopyService, 'sourceOverview' | 'resultOverview'>
  workflows: Pick<WorkflowService, 'get'>
  waitMs?: number
}

/** Shows agents what a person would see, small enough for an AI model to read (decision 18 of the API design). */
export class AgentPicturesService {
  readonly #deps: AgentPicturesServiceDependencies

  constructor(deps: AgentPicturesServiceDependencies) {
    this.#deps = deps
  }

  async look(
    actor: Actor,
    input: unknown,
    signal?: AbortSignal,
  ): Promise<SeenPicture> {
    const asked = checkedInput(lookSchema, input, BAD_LOOK)
    const { copies } = this.#deps
    switch (asked.kind) {
      case 'document':
        return this.#document(actor, asked, signal)
      case 'workflow':
        return this.#workflow(actor, asked, signal)
      case 'image':
        return {
          ...(await copies.sourceOverview(actor, asked.id, signal)),
          notes: {},
        }
      case 'result':
        return {
          ...(await copies.resultOverview(actor, asked.id, signal)),
          notes: {},
        }
    }
  }

  async #document(
    actor: Actor,
    { id: documentId, stepId }: LookAt<'document'>,
    signal: AbortSignal | undefined,
  ): Promise<SeenPicture> {
    const { renders } = this.#deps
    const { result } = await this.#drawn(
      actor,
      () =>
        renders.requestPreview(
          actor,
          documentId,
          stepId === undefined ? {} : { throughStepId: stepId },
        ),
      signal,
    )
    if (result?.kind !== JobKind.Preview) throw new JobFailedError(NOT_DRAWN)
    const { stream } = await renders.fetch(
      actor,
      documentId,
      RenderKind.Preview,
      result.key,
    )
    const { pendingStepIds, problems } = result
    return {
      ...(await shrunkRender(stream, result)),
      notes: {
        ...(pendingStepIds.length === 0
          ? {}
          : { aiStepsNotRun: pendingStepIds }),
        ...(problems.length === 0 ? {} : { problems }),
      },
    }
  }

  async #workflow(
    actor: Actor,
    { id: workflowId, stepId, imageId }: LookAt<'workflow'>,
    signal: AbortSignal | undefined,
  ): Promise<SeenPicture> {
    const { renders } = this.#deps
    const nodeId = stepId ?? (await this.#lastStep(actor, workflowId))
    const { result } = await this.#drawn(
      actor,
      () =>
        renders.requestWorkflowPreview(actor, workflowId, {
          nodeId,
          ...(imageId === undefined ? {} : { sourceId: imageId }),
        }),
      signal,
    )
    if (result?.kind !== JobKind.WorkflowPreview || result.picture === null) {
      throw new JobFailedError(NOT_DRAWN)
    }
    const { key, ...size } = result.picture
    const { stream } = await renders.fetchWorkflow(
      actor,
      workflowId,
      RenderKind.Preview,
      key,
    )
    return { ...(await shrunkRender(stream, size)), notes: {} }
  }

  async #lastStep(actor: Actor, workflowId: string): Promise<string> {
    const { pipeline } = await this.#deps.workflows.get(actor, workflowId)
    const last = pipeline.steps.at(-1)
    if (last === undefined) throw new ValidationError(NO_STEPS)
    return last.id
  }

  /** The Job that drew what `ask` asks for. A newer request for the same picture cancels an older one, so a cancelled one is asked for again. */
  async #drawn(
    actor: Actor,
    ask: () => Promise<JobView>,
    signal: AbortSignal | undefined,
  ): Promise<JobView> {
    const { jobs, waitMs = LOOK_WAIT_MS } = this.#deps
    for (let count = 0; count < TRIES; count += 1) {
      const asked = await ask()
      const job = await jobs.waitUpTo(actor, asked.id, waitMs, signal)
      if (job.state === JobState.Done) return job
      if (job.state === JobState.Failed) {
        throw new JobFailedError(job.error ?? NOT_DRAWN)
      }
      if (!isTerminal(job.state)) break
    }
    throw new UnavailableError(STILL_DRAWING)
  }
}
