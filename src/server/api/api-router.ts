import { implement } from '@orpc/server'
import type { Router } from '@orpc/server'

import { apiContract } from '@/features/api/contract'

import type { Handlers } from '../handlers/handlers.ts'
import { apiMiddleware } from './api-base.ts'
import type { ApiChecks, ApiContext } from './api-base.ts'

export type ApiDependencies = ApiChecks & { handlers: Handlers }

/** Each endpoint, behind the checks they all share, calling its one handler. */
export function createApiRouter({
  handlers,
  ...checks
}: ApiDependencies): Router<typeof apiContract, ApiContext> {
  const { identify, once } = apiMiddleware(checks)
  const api = implement(apiContract)
    .$context<ApiContext>()
    .use(identify)
    .use(once)
  const { documents, drawing, jobs, keybindings, runs, workflows } = api
  return api.router({
    documents: {
      list: documents.list.handler(({ context: { actor }, input }) =>
        handlers.documents.list({ actor, ...input }),
      ),
      create: documents.create.handler(({ context: { actor }, input }) =>
        handlers.documents.create({ actor, ...input }),
      ),
      get: documents.get.handler(({ context: { actor }, input }) =>
        handlers.documents.get({ actor, ...input }),
      ),
      update: documents.update.handler(({ context: { actor }, input }) =>
        handlers.documents.update({ actor, ...input }),
      ),
      delete: documents.delete.handler(({ context: { actor }, input }) =>
        handlers.documents.delete({ actor, ...input }),
      ),
      change: documents.change.handler(({ context: { actor }, input }) =>
        handlers.documents.change({ actor, ...input }),
      ),
      undo: documents.undo.handler(({ context: { actor }, input }) =>
        handlers.documents.undo({ actor, ...input }),
      ),
      redo: documents.redo.handler(({ context: { actor }, input }) =>
        handlers.documents.redo({ actor, ...input }),
      ),
      file: documents.file.handler(({ context: { actor }, input }) =>
        handlers.bundles.file({ actor, ...input }),
      ),
      import: documents.import.handler(({ context: { actor }, input }) =>
        handlers.bundles.import({ actor, ...input }),
      ),
      fromWorkflow: documents.fromWorkflow.handler(
        ({ context: { actor }, input }) =>
          handlers.createFrom.document({ actor, ...input }),
      ),
      inputLayers: documents.inputLayers.handler(
        ({ context: { actor }, input }) =>
          handlers.createFrom.inputLayers({ actor, ...input }),
      ),
      embeddedLayer: documents.embeddedLayer.handler(
        ({ context: { actor }, input }) =>
          handlers.createFrom.documentLayer({ actor, ...input }),
      ),
    },
    drawing: {
      document: drawing.document.handler(({ context: { actor }, input }) =>
        handlers.renders.drawing({ actor, ...input }),
      ),
      part: drawing.part.handler(({ context: { actor }, input }) =>
        handlers.renders.drawingPart({ actor, ...input }),
      ),
    },
    keybindings: {
      get: keybindings.get.handler(({ context: { actor } }) =>
        handlers.keybindings.get({ actor }),
      ),
      save: keybindings.save.handler(({ context: { actor }, input }) =>
        handlers.keybindings.save({ actor, body: input }),
      ),
    },
    jobs: {
      list: jobs.list.handler(({ context: { actor }, input }) =>
        handlers.jobs.list({ actor, ...input }),
      ),
      get: jobs.get.handler(({ context: { actor }, input }) =>
        handlers.jobs.get({ actor, ...input }),
      ),
      cancel: jobs.cancel.handler(({ context: { actor }, input }) =>
        handlers.jobs.cancel({ actor, ...input }),
      ),
    },
    runs: {
      list: runs.list.handler(({ context: { actor }, input }) =>
        handlers.workflows.listRuns({ actor, ...input }),
      ),
      get: runs.get.handler(({ context: { actor }, input }) =>
        handlers.workflows.getRun({ actor, ...input }),
      ),
      cancel: runs.cancel.handler(({ context: { actor }, input }) =>
        handlers.workflows.cancelRun({ actor, ...input }),
      ),
      delete: runs.delete.handler(({ context: { actor }, input }) =>
        handlers.workflows.deleteRun({ actor, ...input }),
      ),
      file: runs.file.handler(({ context: { actor }, input }) =>
        handlers.workflows.runFile({ actor, ...input }),
      ),
    },
    workflows: {
      list: workflows.list.handler(({ context: { actor }, input }) =>
        handlers.workflows.list({ actor, ...input }),
      ),
      suggestName: workflows.suggestName.handler(
        ({ context: { actor }, input }) =>
          handlers.workflows.suggestName({ actor, ...input }),
      ),
      create: workflows.create.handler(({ context: { actor }, input }) =>
        handlers.workflows.create({ actor, ...input }),
      ),
      get: workflows.get.handler(({ context: { actor }, input }) =>
        handlers.workflows.get({ actor, ...input }),
      ),
      update: workflows.update.handler(({ context: { actor }, input }) =>
        handlers.workflows.update({ actor, ...input }),
      ),
      delete: workflows.delete.handler(({ context: { actor }, input }) =>
        handlers.workflows.delete({ actor, ...input }),
      ),
      change: workflows.change.handler(({ context: { actor }, input }) =>
        handlers.workflows.change({ actor, ...input }),
      ),
      undo: workflows.undo.handler(({ context: { actor }, input }) =>
        handlers.workflows.undo({ actor, ...input }),
      ),
      redo: workflows.redo.handler(({ context: { actor }, input }) =>
        handlers.workflows.redo({ actor, ...input }),
      ),
      run: workflows.run.handler(({ context: { actor }, input }) =>
        handlers.workflows.run({ actor, ...input }),
      ),
      fromDocument: workflows.fromDocument.handler(
        ({ context: { actor }, input }) =>
          handlers.createFrom.workflow({ actor, ...input }),
      ),
      embeddedLayer: workflows.embeddedLayer.handler(
        ({ context: { actor }, input }) =>
          handlers.createFrom.workflowLayer({ actor, ...input }),
      ),
    },
  })
}
