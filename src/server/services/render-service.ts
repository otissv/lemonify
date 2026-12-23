import type { Readable } from 'node:stream'

import { stepsBefore, stepsThrough } from '@/features/pipeline/step-input'
import { thumbnailStepIds } from '@/features/pipeline/step-thumbnails'
import { ExportSettingsSchema } from '@/features/export/export-settings'
import type {
  ExportFormat,
  ExportSettings,
} from '@/features/export/export-settings'
import { writableExportFormats } from '@/features/export/server/export-formats'

import type { AiToolRegistry } from '../ai/ai-tool-registry.ts'
import type { DocumentDao, DocumentRecord } from '../dao/document-dao.ts'
import type { WorkflowDao, WorkflowRecord } from '../dao/workflow-dao.ts'
import { workflowPreviewNodeIds } from '@/features/workflows/workflow-graph-layout'
import type { JobDao } from '../dao/job-dao.ts'
import { ResultKind } from '../dao/result-dao.ts'
import type { Actor } from '../domain/actor.ts'
import { isoNow } from '../domain/clock.ts'
import type { Clock } from '../domain/clock.ts'
import { requireOwned } from '../domain/ownership.ts'
import { ConflictError, NotFoundError, ValidationError } from '../errors.ts'
import { requireCompletePlan } from '../jobs/handlers/export-handler.ts'
import { JobKind } from '../jobs/job-types.ts'
import type { JobPayload, JobRecord } from '../jobs/job-types.ts'
import {
  PlanInputQuerySchema,
  drawingPartParams,
  queryOfPart,
} from '@/features/pipeline/plan/plan-inputs'
import type {
  PlanInputQuery,
  PlanInputs,
} from '@/features/pipeline/plan/plan-inputs'
import type { DocumentPlanner } from '../render/document-planner.ts'
import { exportFormatOptions } from '../tools/image-engine.ts'
import {
  RENDER_MEDIA_TYPE,
  RenderKind,
  isRenderKey,
} from '../tools/render-store.ts'
import type { RenderStore } from '../tools/render-store.ts'
import { StoredPyramids } from '../tools/stored-pyramids.ts'
import type { EncodedTile } from '../tools/stored-pyramids.ts'
import { RenderError } from '../tools/render-error.ts'
import { checkedInput } from './checked-input.ts'
import type { JobService } from './job-service.ts'
import type { JobView } from '@/features/jobs/job-view'
import { toView } from './job-service.ts'
import type { ResultService } from './result-service.ts'
import { WorkerPool } from '@/features/ai/ai-tools'
import type { PyramidInfo, TileAddress } from '@/lib/images/tile-pyramid'

const BAD_PART = 'That is not something a document is drawn with.'
const MISSING_DOCUMENT = 'That image does not exist.'
const MISSING_WORKFLOW = 'That workflow does not exist.'
const MISSING_RENDER = 'That picture is not available. Request it again.'

const ONE_STEP_VIEW =
  'Ask for the picture before a step or through it, not both.'
const NO_SUCH_STEP = 'The document has no such step.'
const NO_SUCH_NODE = 'The workflow has no such node.'
const NOT_AN_AI_STEP = 'That step is not an AI step that is switched on.'
const ALREADY_RUN = 'This AI step has already been run.'
const EARLIER_FIRST = 'Run the earlier AI steps first.'
const NO_MAX = Number.MAX_SAFE_INTEGER

export type PreviewOptions = {
  /** Show the picture this step acts on instead of the whole Pipeline. */
  beforeStepId?: string
  /** Show the picture this step leaves, with the steps after it left out. Not together with `beforeStepId`. */
  throughStepId?: string
}

export type ThumbnailOptions = {
  stepIds?: ReadonlyArray<string>
  beforeStepIds?: ReadonlyArray<string>
  /** Steps whose picture through them to keep as tiles, for the browser engines to draw the small pictures after them on (decision 36 of the browser preview to-do). */
  tileStepIds?: ReadonlyArray<string>
}

function sameIds(
  asked: ReadonlyArray<string> | undefined,
  queued: ReadonlyArray<string> | undefined,
): boolean {
  const left = asked ?? []
  const right = queued ?? []
  return (
    left.length === right.length &&
    left.every((id, index) => id === right[index])
  )
}

export type RenderServiceDependencies = {
  documents: DocumentDao
  workflows: WorkflowDao
  planner: DocumentPlanner
  jobs: JobService
  jobDao: JobDao
  results: ResultService
  renders: RenderStore
  registry: AiToolRegistry
  clock: Clock
}

export type OpenedRender = {
  stream: Readable
  mediaType: string
}

export type ClearedResults = {
  removed: number
}

/**
 * Asks for pictures of a Document. Nothing here renders inline: every request
 * checks ownership, queues a Job and returns it, so a slow render never holds
 * a web request and the same rules apply to the website and the CLI.
 */
/** Which input image a workflow's pictures show, and which nodes get thumbnails; each left out means the last image added, or every node. */
export type WorkflowPictureOptions = {
  nodeIds?: ReadonlyArray<string>
  /** Nodes whose full-size picture is kept as tiles for the browser engines (decision 37 of the browser preview to-do). */
  tileNodeIds?: ReadonlyArray<string>
  sourceId?: string
}

/** The full-size workflow picture the browser engines draw on: through which node, with which input image. */
export type WorkflowTilesOptions = {
  throughStepId: string
  sourceId?: string
}

const NOT_AN_INPUT_IMAGE =
  "That image is not one of the workflow's input images."

/** Every node of the workflow's diagram that has a picture: its steps, and the canvas, inputs and output. */
function workflowNodeIdsOf(workflow: WorkflowRecord): string[] {
  return workflowPreviewNodeIds({
    id: workflow.id,
    name: workflow.name,
    ...workflow.definition,
  })
}

/** Refuses an image that is not one of the workflow's input images. */
function requireInputImage(
  workflow: WorkflowRecord,
  sourceId: string | undefined,
): void {
  if (sourceId === undefined) return
  if (!workflow.definition.inputs.includes(sourceId)) {
    throw new ValidationError(NOT_AN_INPUT_IMAGE)
  }
}

export class RenderService {
  readonly #deps: RenderServiceDependencies
  readonly #pyramids: StoredPyramids

  constructor(deps: RenderServiceDependencies) {
    this.#deps = deps
    this.#pyramids = new StoredPyramids(deps.renders)
  }

  /**
   * Queues a preview of the Document as it is now, or of the picture a step
   * acts on when `beforeStepId` is given. A newer request replaces older ones
   * for the same Document (latest wins); asking twice for the same revision and
   * step returns the Job already queued.
   */
  requestPreview(
    actor: Actor,
    documentId: string,
    options: PreviewOptions = {},
  ): Promise<JobView> {
    return this.#preview(actor, documentId, options, false)
  }

  /**
   * Queues the same picture as `requestPreview`, at full size and kept as
   * tiles, which the browser engines draw the later steps on (decisions 5 and
   * 27 of the browser preview to-do). Latest wins among these only, so it
   * never cancels a preview shown on the page, nor is cancelled by one.
   */
  requestPictureTiles(
    actor: Actor,
    documentId: string,
    options: PreviewOptions = {},
  ): Promise<JobView> {
    return this.#preview(actor, documentId, options, true)
  }

  async #preview(
    actor: Actor,
    documentId: string,
    options: PreviewOptions,
    tiles: boolean,
  ): Promise<JobView> {
    const document = await this.#owned(actor, documentId)
    const { beforeStepId, throughStepId } = options
    if (beforeStepId !== undefined && throughStepId !== undefined) {
      throw new ValidationError(ONE_STEP_VIEW)
    }
    if (
      (beforeStepId !== undefined &&
        stepsBefore(document.pipeline, beforeStepId) === undefined) ||
      (throughStepId !== undefined &&
        stepsThrough(document.pipeline, throughStepId) === undefined)
    ) {
      throw new ValidationError(NO_SUCH_STEP)
    }
    const isTiles = (payload: JobPayload): boolean =>
      payload.kind === JobKind.Preview && (payload.tiles === true) === tiles
    return this.#latestOnly(
      actor,
      document,
      JobKind.Preview,
      async () => [
        {
          kind: JobKind.Preview,
          payload: {
            kind: JobKind.Preview,
            documentId,
            revision: document.revision,
            ...(beforeStepId === undefined ? {} : { beforeStepId }),
            ...(throughStepId === undefined ? {} : { throughStepId }),
            ...(tiles ? { tiles: true as const } : {}),
          },
          pool: WorkerPool.Cpu,
          groupKey: documentId,
          documentId,
        },
      ],
      (payload) =>
        payload.kind === JobKind.Preview &&
        payload.beforeStepId === beforeStepId &&
        payload.throughStepId === throughStepId,
      isTiles,
    )
  }

  /**
   * Queues small pictures: one after each of `stepIds` (all of the steps when
   * none are given) and one before each of `beforeStepIds`, which is what the
   * step acts on, and keeps the picture through each of `tileStepIds` as
   * tiles (decision 36 of the browser preview to-do). A request for a newer
   * revision cancels the Jobs of older ones; asking again for the same
   * pictures at the same revision returns the Job already queued. A Job for
   * other pictures of the same revision is left to finish: another tab, or a
   * tab drawing with another engine, waits for it, and cancelling it would
   * leave that tab with none.
   */
  async requestThumbnails(
    actor: Actor,
    documentId: string,
    options: ThumbnailOptions = {},
  ): Promise<JobView> {
    const document = await this.#owned(actor, documentId)
    const ids = options.stepIds ?? thumbnailStepIds(document.pipeline.steps)
    const beforeIds = options.beforeStepIds ?? []
    const tileIds = options.tileStepIds ?? []
    for (const id of beforeIds) {
      if (stepsBefore(document.pipeline, id) === undefined) {
        throw new ValidationError(NO_SUCH_STEP)
      }
    }
    for (const id of tileIds) {
      if (stepsThrough(document.pipeline, id) === undefined) {
        throw new ValidationError(NO_SUCH_STEP)
      }
    }
    const asksTheSame = (payload: JobPayload): boolean =>
      payload.kind === JobKind.Thumbnail &&
      sameIds(ids, payload.stepIds) &&
      sameIds(beforeIds, payload.beforeStepIds) &&
      sameIds(tileIds, payload.tileStepIds)
    return this.#latestOnly(
      actor,
      document,
      JobKind.Thumbnail,
      async () => [
        {
          kind: JobKind.Thumbnail,
          payload: {
            kind: JobKind.Thumbnail,
            documentId,
            revision: document.revision,
            stepIds: [...ids],
            ...(beforeIds.length === 0
              ? {}
              : { beforeStepIds: [...beforeIds] }),
            ...(tileIds.length === 0 ? {} : { tileStepIds: [...tileIds] }),
          },
          pool: WorkerPool.Cpu,
          groupKey: documentId,
          documentId,
        },
      ],
      asksTheSame,
      (payload) =>
        payload.kind === JobKind.Thumbnail &&
        (payload.revision !== document.revision || asksTheSame(payload)),
    )
  }

  /**
   * Queues small pictures under each node of a workflow diagram, with
   * `sourceId` (one of its input images) drawn in its input layer, or the
   * last added, and keeps the picture through each of `tileNodeIds` as tiles
   * (decision 37 of the browser preview to-do). A request for a newer
   * revision cancels the Jobs of older ones; asking again for the same
   * pictures returns the Job already queued, and a Job for other pictures of
   * the same revision is left to finish, as with a document's.
   */
  async requestWorkflowThumbnails(
    actor: Actor,
    workflowId: string,
    options: WorkflowPictureOptions = {},
  ): Promise<JobView> {
    const { nodeIds, sourceId } = options
    const workflow = await this.#ownedWorkflow(actor, workflowId)
    requireInputImage(workflow, sourceId)
    const known = workflowNodeIdsOf(workflow)
    const ids = nodeIds ?? known
    const tileIds = options.tileNodeIds ?? []
    for (const id of tileIds) {
      if (!known.includes(id)) throw new ValidationError(NO_SUCH_NODE)
    }
    const asksTheSame = (payload: JobPayload): boolean =>
      payload.kind === JobKind.WorkflowThumbnail &&
      payload.sourceId === sourceId &&
      sameIds(ids, payload.nodeIds) &&
      sameIds(tileIds, payload.tileNodeIds)
    return this.#latestOnlyWorkflow(
      actor,
      workflow,
      JobKind.WorkflowThumbnail,
      async () => [
        {
          kind: JobKind.WorkflowThumbnail,
          payload: {
            kind: JobKind.WorkflowThumbnail,
            workflowId,
            revision: workflow.revision,
            nodeIds: [...ids],
            ...(tileIds.length === 0 ? {} : { tileNodeIds: [...tileIds] }),
            ...(sourceId === undefined ? {} : { sourceId }),
          },
          pool: WorkerPool.Cpu,
          groupKey: workflowId,
        },
      ],
      asksTheSame,
      (payload) =>
        payload.kind === JobKind.WorkflowThumbnail &&
        (payload.revision !== workflow.revision || asksTheSame(payload)),
    )
  }

  /**
   * Queues the large picture of one workflow diagram node: a step, or the
   * canvas, inputs or output, with `sourceId` (one of its input images) drawn
   * in its input layer, or the last added. A newer request for another node,
   * image or revision replaces older ones (latest wins); asking again for the
   * same returns the Job already queued.
   */
  requestWorkflowPreview(
    actor: Actor,
    workflowId: string,
    nodeId: string,
    sourceId?: string,
  ): Promise<JobView> {
    return this.#workflowPreview(actor, workflowId, nodeId, sourceId, false)
  }

  /**
   * Queues the same picture as `requestWorkflowPreview` through
   * `throughStepId`, at full size and kept as tiles, which the browser
   * engines draw the nodes after it on (decision 37 of the browser preview
   * to-do). Latest wins among these only, so it never cancels the picture
   * shown beside the diagram, nor is cancelled by it.
   */
  requestWorkflowPictureTiles(
    actor: Actor,
    workflowId: string,
    options: WorkflowTilesOptions,
  ): Promise<JobView> {
    return this.#workflowPreview(
      actor,
      workflowId,
      options.throughStepId,
      options.sourceId,
      true,
    )
  }

  async #workflowPreview(
    actor: Actor,
    workflowId: string,
    nodeId: string,
    sourceId: string | undefined,
    tiles: boolean,
  ): Promise<JobView> {
    const workflow = await this.#ownedWorkflow(actor, workflowId)
    requireInputImage(workflow, sourceId)
    if (!workflowNodeIdsOf(workflow).includes(nodeId)) {
      throw new ValidationError(NO_SUCH_NODE)
    }
    return this.#latestOnlyWorkflow(
      actor,
      workflow,
      JobKind.WorkflowPreview,
      async () => [
        {
          kind: JobKind.WorkflowPreview,
          payload: {
            kind: JobKind.WorkflowPreview,
            workflowId,
            revision: workflow.revision,
            nodeId,
            ...(sourceId === undefined ? {} : { sourceId }),
            ...(tiles ? { tiles: true as const } : {}),
          },
          pool: WorkerPool.Cpu,
          groupKey: workflowId,
        },
      ],
      (payload) =>
        payload.kind === JobKind.WorkflowPreview &&
        payload.nodeId === nodeId &&
        payload.sourceId === sourceId,
      (payload) =>
        payload.kind === JobKind.WorkflowPreview &&
        (payload.tiles === true) === tiles,
    )
  }

  /** Queues an AI step to run; the earlier AI steps must have Results already. */
  async requestAiStep(
    actor: Actor,
    documentId: string,
    stepId: string,
  ): Promise<JobView> {
    const document = await this.#owned(actor, documentId)
    const plan = await this.#deps.planner.plan(document)
    const waiting = plan.pending.find(({ step }) => step.id === stepId)
    if (waiting === undefined) {
      throw plan.aiSteps.some((planned) => planned.stepId === stepId)
        ? new ConflictError(ALREADY_RUN)
        : new ValidationError(NOT_AN_AI_STEP)
    }
    // A step inside a document layer is that document's: it runs and keeps it.
    if (waiting.documentId !== undefined && waiting.documentId !== documentId) {
      return this.requestAiStep(actor, waiting.documentId, stepId)
    }
    if (plan.pending[0] !== waiting) throw new ValidationError(EARLIER_FIRST)
    const { work } = waiting
    const entry = this.#deps.registry.get(work.tool)
    const active = await this.#activeJob(
      document,
      JobKind.AiStep,
      (job) =>
        job.payload.kind === JobKind.AiStep && job.payload.stepId === stepId,
    )
    if (active !== undefined) return toView(active)
    await this.#deps.results.assertWithinQuota(actor)
    const [queued] = await this.#deps.jobs.enqueue(actor, [
      {
        kind: JobKind.AiStep,
        payload: {
          kind: JobKind.AiStep,
          documentId,
          revision: document.revision,
          stepId,
          tool: work.tool,
          batchKey: entry.batchKey(work.settings),
        },
        pool: entry.summary.pool,
        groupKey: documentId,
        documentId,
      },
    ])
    return this.#only(queued)
  }

  /** Queues a full-size export. Refused now, not later, when it could not be made. */
  async requestExport(
    actor: Actor,
    documentId: string,
    settings: ExportSettings,
    width?: number,
  ): Promise<JobView> {
    const document = await this.#owned(actor, documentId)
    const checked = ExportSettingsSchema.safeParse(settings)
    if (!checked.success) {
      throw new ValidationError('The export settings are not valid.')
    }
    this.#checkOptions(checked.data)
    requireCompletePlan(
      await this.#deps.planner.plan(document),
      document.pipeline,
    )
    await this.#deps.results.assertWithinQuota(actor)
    const [queued] = await this.#deps.jobs.enqueue(actor, [
      {
        kind: JobKind.Export,
        payload: {
          kind: JobKind.Export,
          documentId,
          revision: document.revision,
          settings: checked.data,
          width,
        },
        pool: WorkerPool.Cpu,
        groupKey: documentId,
        documentId,
      },
    ])
    return this.#only(queued)
  }

  /** The export formats this machine can write, in the order the picker shows them. */
  exportFormats(): Promise<Array<ExportFormat>> {
    return writableExportFormats()
  }

  /**
   * Everything planning the User's document reads, so the browser plans it as
   * the server does (section 3 of the browser preview to-do): the images,
   * used documents and workflows, paintings and AI results it reaches, each
   * checked to be the User's.
   */
  async planInputs(actor: Actor, documentId: string): Promise<PlanInputs> {
    return this.#deps.planner.inputs(await this.#owned(actor, documentId))
  }

  /** The one thing an address asks for; see `planInput`. */
  async drawingPart(actor: Actor, address: unknown): Promise<PlanInputs> {
    const part = checkedInput(drawingPartParams, address, BAD_PART)
    return this.planInput(
      actor,
      checkedInput(PlanInputQuerySchema, queryOfPart(part), BAD_PART),
    )
  }

  /** One thing planning reads that the browser has not seen yet, answered for the User: null when it is gone or not theirs. */
  planInput(actor: Actor, query: PlanInputQuery): Promise<PlanInputs> {
    return this.#deps.planner.input(actor.userId, query)
  }

  /** A stored preview or thumbnail, for serving. */
  async fetch(
    actor: Actor,
    documentId: string,
    kind: RenderKind,
    key: string,
  ): Promise<OpenedRender> {
    await this.#owned(actor, documentId)
    return this.#openRender(kind, key)
  }

  /** The size of a full-size picture of the Document kept as tiles, and the side of its tiles. */
  async pictureInfo(
    actor: Actor,
    documentId: string,
    key: string,
  ): Promise<PyramidInfo> {
    await this.#owned(actor, documentId)
    const info = await this.#pyramids.info(
      RenderKind.PreviewTiles,
      this.#renderKey(key),
    )
    if (info === undefined) throw new NotFoundError(MISSING_RENDER)
    return info
  }

  /** One tile of a full-size picture of the Document. */
  async pictureTile(
    actor: Actor,
    documentId: string,
    key: string,
    tile: TileAddress,
  ): Promise<EncodedTile> {
    await this.#owned(actor, documentId)
    const encoded = await this.#pyramids.tile(
      RenderKind.PreviewTiles,
      this.#renderKey(key),
      tile,
    )
    if (encoded === undefined) throw new NotFoundError(MISSING_RENDER)
    return encoded
  }

  /** The size of a full-size picture of the workflow kept as tiles, and the side of its tiles. */
  async workflowPictureInfo(
    actor: Actor,
    workflowId: string,
    key: string,
  ): Promise<PyramidInfo> {
    await this.#ownedWorkflow(actor, workflowId)
    const info = await this.#pyramids.info(
      RenderKind.PreviewTiles,
      this.#renderKey(key),
    )
    if (info === undefined) throw new NotFoundError(MISSING_RENDER)
    return info
  }

  /** One tile of a full-size picture of the workflow. */
  async workflowPictureTile(
    actor: Actor,
    workflowId: string,
    key: string,
    tile: TileAddress,
  ): Promise<EncodedTile> {
    await this.#ownedWorkflow(actor, workflowId)
    const encoded = await this.#pyramids.tile(
      RenderKind.PreviewTiles,
      this.#renderKey(key),
      tile,
    )
    if (encoded === undefined) throw new NotFoundError(MISSING_RENDER)
    return encoded
  }

  /** A render key as the cache names renders, or missing. */
  #renderKey(key: string): string {
    if (!isRenderKey(key)) throw new NotFoundError(MISSING_RENDER)
    return key
  }

  /** A stored workflow diagram thumbnail or node preview. */
  async fetchWorkflow(
    actor: Actor,
    workflowId: string,
    kind: RenderKind,
    key: string,
  ): Promise<OpenedRender> {
    await this.#ownedWorkflow(actor, workflowId)
    return this.#openRender(kind, key)
  }

  async #openRender(kind: RenderKind, key: string): Promise<OpenedRender> {
    const { renders } = this.#deps
    let found: string | undefined
    try {
      found = await renders.find(kind, key)
    } catch (error) {
      if (error instanceof TypeError) throw new NotFoundError(MISSING_RENDER)
      throw error
    }
    if (found === undefined) throw new NotFoundError(MISSING_RENDER)
    return { stream: renders.open(kind, key), mediaType: RENDER_MEDIA_TYPE }
  }

  async #ownedWorkflow(
    actor: Actor,
    workflowId: string,
  ): Promise<WorkflowRecord> {
    return requireOwned(
      actor,
      await this.#deps.workflows.findById(workflowId),
      MISSING_WORKFLOW,
    )
  }

  async #latestOnlyWorkflow(
    actor: Actor,
    workflow: WorkflowRecord,
    kind: JobKind,
    build: () => Promise<Parameters<JobService['enqueue']>[1]>,
    asked: (payload: JobPayload) => boolean = () => true,
    among: (payload: JobPayload) => boolean = () => true,
  ): Promise<JobView> {
    const { jobDao, clock, jobs } = this.#deps
    const active = (await jobDao.listActive({ kinds: [kind] })).filter(
      (job) =>
        job.ownerId === actor.userId &&
        job.groupKey === workflow.id &&
        job.payload.kind === kind,
    )
    let current: JobRecord | undefined
    for (const job of active) {
      if (!among(job.payload)) continue
      const revision = 'revision' in job.payload ? job.payload.revision : NO_MAX
      if (revision === workflow.revision && asked(job.payload)) {
        current ??= job
      } else await jobDao.requestCancel(job.id, isoNow(clock))
    }
    if (current !== undefined) return toView(current)
    const [queued] = await jobs.enqueue(actor, await build())
    return this.#only(queued)
  }

  /**
   * Deletes the AI Results the Document's current Pipeline no longer uses.
   * Undo may bring a step back, and that step then has to run again.
   * Exports are never touched: they are deliveries, not working images.
   */
  async clearUnusedResults(
    actor: Actor,
    documentId: string,
  ): Promise<ClearedResults> {
    const document = await this.#owned(actor, documentId)
    const plan = await this.#deps.planner.plan(document, {
      assumeAiResults: true,
    })
    const used = new Set<string>()
    for (const { key } of plan.aiSteps) used.add(key)
    const stored = await this.#deps.results.list(actor, {
      documentId,
      kind: ResultKind.AiStep,
    })
    let removed = 0
    for (const result of stored) {
      if (used.has(result.key)) continue
      await this.#deps.results.delete(actor, result.id)
      removed += 1
    }
    return { removed }
  }

  async #owned(actor: Actor, documentId: string): Promise<DocumentRecord> {
    return requireOwned(
      actor,
      await this.#deps.documents.findById(documentId),
      MISSING_DOCUMENT,
    )
  }

  #only(job: JobRecord | undefined): JobView {
    if (job === undefined) throw new Error('A job was not queued.')
    return toView(job)
  }

  #checkOptions(settings: ExportSettings): void {
    try {
      exportFormatOptions(settings)
    } catch (error) {
      if (error instanceof RenderError) throw new ValidationError(error.message)
      throw error
    }
  }

  async #activeJob(
    document: DocumentRecord,
    kind: JobKind,
    matches: (job: JobRecord) => boolean,
  ): Promise<JobRecord | undefined> {
    const active = await this.#deps.jobDao.listActive({
      documentId: document.id,
      kinds: [kind],
    })
    return active.find(
      (job) =>
        matches(job) &&
        'revision' in job.payload &&
        job.payload.revision === document.revision,
    )
  }

  /** Among the active Jobs of this kind that `among` accepts, cancels those for older revisions of the Document or for another picture, then queues a new one unless one is already queued for this revision. */
  async #latestOnly(
    actor: Actor,
    document: DocumentRecord,
    kind: JobKind,
    build: () => Promise<Parameters<JobService['enqueue']>[1]>,
    asked: (payload: JobPayload) => boolean = () => true,
    among: (payload: JobPayload) => boolean = () => true,
  ): Promise<JobView> {
    const { jobDao, clock, jobs } = this.#deps
    const active = await jobDao.listActive({
      documentId: document.id,
      kinds: [kind],
    })
    let current: JobRecord | undefined
    for (const job of active) {
      if (!among(job.payload)) continue
      const revision = 'revision' in job.payload ? job.payload.revision : NO_MAX
      if (revision === document.revision && asked(job.payload)) {
        current ??= job
      } else await jobDao.requestCancel(job.id, isoNow(clock))
    }
    if (current !== undefined) return toView(current)
    const [queued] = await jobs.enqueue(actor, await build())
    return this.#only(queued)
  }
}
