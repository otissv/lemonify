import { createServerFn } from '@tanstack/react-start'
import { z } from 'zod'

import { ExportSettingsSchema } from '@/features/export/export-settings'
import { PlanInputQuerySchema } from '@/features/pipeline/plan/plan-inputs'
import type { PlanInputs } from '@/features/pipeline/plan/plan-inputs'
import { PROTECTED_CHAIN, protectedChain } from '@/server/http/chains'
import { appFor } from '@/server/http/server-fn-context'

import type { JobView } from '@/server/services/job-service'
import type { ClearedResults } from '@/server/services/render-service'

const DocumentSchema = z.object({ documentId: z.string().min(1) })

/** Everything planning the document reads, for the browser to plan it as the server does. */
export const getPlanInputs = createServerFn({ method: 'GET' })
  .middleware(PROTECTED_CHAIN)
  .validator(DocumentSchema)
  .handler(async ({ context, data }): Promise<PlanInputs> => {
    const { app, actor } = await appFor(context)
    return app.renders.planInputs(actor, data.documentId)
  })

/** One thing planning reads that the browser has not seen yet. */
export const getPlanInput = createServerFn({ method: 'GET' })
  .middleware(PROTECTED_CHAIN)
  .validator(PlanInputQuerySchema)
  .handler(async ({ context, data }): Promise<PlanInputs> => {
    const { app, actor } = await appFor(context)
    return app.renders.planInput(actor, data)
  })

/** Queues a preview of the Document as it is now, or of the picture before a step; returns the Job to follow. */
export const requestPreview = createServerFn({ method: 'POST' })
  .middleware(protectedChain('queue'))
  .validator(
    DocumentSchema.extend({
      beforeStepId: z.string().min(1).optional(),
      throughStepId: z.string().min(1).optional(),
    }),
  )
  .handler(async ({ context, data }): Promise<JobView> => {
    const { app, actor } = await appFor(context)
    return app.renders.requestPreview(actor, data.documentId, {
      ...(data.beforeStepId === undefined
        ? {}
        : { beforeStepId: data.beforeStepId }),
      ...(data.throughStepId === undefined
        ? {}
        : { throughStepId: data.throughStepId }),
    })
  })

/** Queues the picture through a step at full size as tiles, which the browser engines draw the later steps on (decisions 5 and 27 of the browser preview to-do); returns the Job to follow. */
export const requestPictureTiles = createServerFn({ method: 'POST' })
  .middleware(protectedChain('queue'))
  .validator(
    DocumentSchema.extend({
      throughStepId: z.string().min(1),
    }),
  )
  .handler(async ({ context, data }): Promise<JobView> => {
    const { app, actor } = await appFor(context)
    return app.renders.requestPictureTiles(actor, data.documentId, {
      throughStepId: data.throughStepId,
    })
  })

export const requestThumbnails = createServerFn({ method: 'POST' })
  .middleware(protectedChain('queue'))
  .validator(
    DocumentSchema.extend({
      stepIds: z.array(z.string()).optional(),
      beforeStepIds: z.array(z.string()).optional(),
      tileStepIds: z.array(z.string()).optional(),
    }),
  )
  .handler(async ({ context, data }): Promise<JobView> => {
    const { app, actor } = await appFor(context)
    return app.renders.requestThumbnails(actor, data.documentId, {
      stepIds: data.stepIds,
      beforeStepIds: data.beforeStepIds,
      tileStepIds: data.tileStepIds,
    })
  })

const WorkflowThumbnailSchema = z.object({
  workflowId: z.string().min(1),
  nodeIds: z.array(z.string()).optional(),
  /** Nodes whose full-size picture is kept as tiles for the browser engines. */
  tileNodeIds: z.array(z.string()).optional(),
  /** The input image drawn in the input layer; the last added when absent. */
  sourceId: z.string().min(1).optional(),
})

/** Queues small pictures under each node of a workflow diagram. */
export const requestWorkflowThumbnails = createServerFn({ method: 'POST' })
  .middleware(protectedChain('queue'))
  .validator(WorkflowThumbnailSchema)
  .handler(async ({ context, data }): Promise<JobView> => {
    const { app, actor } = await appFor(context)
    const { workflowId, ...options } = data
    return app.renders.requestWorkflowThumbnails(actor, workflowId, options)
  })

const WorkflowPreviewSchema = z.object({
  workflowId: z.string().min(1),
  nodeId: z.string().min(1),
  /** The input image drawn in the input layer; the last added when absent. */
  sourceId: z.string().min(1).optional(),
})

/** Queues the large picture of one workflow diagram node. */
export const requestWorkflowPreview = createServerFn({ method: 'POST' })
  .middleware(protectedChain('queue'))
  .validator(WorkflowPreviewSchema)
  .handler(async ({ context, data }): Promise<JobView> => {
    const { app, actor } = await appFor(context)
    return app.renders.requestWorkflowPreview(
      actor,
      data.workflowId,
      data.nodeId,
      data.sourceId,
    )
  })

/** Queues a workflow diagram node's picture at full size as tiles, which the browser engines draw the nodes after it on (decision 37 of the browser preview to-do); returns the Job to follow. */
export const requestWorkflowPictureTiles = createServerFn({ method: 'POST' })
  .middleware(protectedChain('queue'))
  .validator(
    WorkflowPreviewSchema.omit({ nodeId: true }).extend({
      throughStepId: z.string().min(1),
    }),
  )
  .handler(async ({ context, data }): Promise<JobView> => {
    const { app, actor } = await appFor(context)
    const { workflowId, ...options } = data
    return app.renders.requestWorkflowPictureTiles(actor, workflowId, options)
  })

export const requestAiStep = createServerFn({ method: 'POST' })
  .middleware(protectedChain('queue'))
  .validator(DocumentSchema.extend({ stepId: z.string().min(1) }))
  .handler(async ({ context, data }): Promise<JobView> => {
    const { app, actor } = await appFor(context)
    return app.renders.requestAiStep(actor, data.documentId, data.stepId)
  })

/** Queues a full-size export; when the Job is done its Result is downloaded from `/api/results/<id>`. */
export const requestExport = createServerFn({ method: 'POST' })
  .middleware(protectedChain('queue'))
  .validator(
    DocumentSchema.extend({
      settings: ExportSettingsSchema,
      width: z.number().int().positive().optional(),
    }),
  )
  .handler(async ({ context, data }): Promise<JobView> => {
    const { app, actor } = await appFor(context)
    return app.renders.requestExport(
      actor,
      data.documentId,
      data.settings,
      data.width,
    )
  })

export const clearUnusedResults = createServerFn({ method: 'POST' })
  .middleware(PROTECTED_CHAIN)
  .validator(DocumentSchema)
  .handler(async ({ context, data }): Promise<ClearedResults> => {
    const { app, actor } = await appFor(context)
    return app.renders.clearUnusedResults(actor, data.documentId)
  })
