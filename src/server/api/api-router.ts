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
  const open = implement(apiContract).$context<ApiContext>()
  const api = open.use(identify).use(once)
  const {
    activity,
    aiLayerTools,
    aiModels,
    aiSteps,
    aiTools,
    agents,
    apiKeys,
    credits,
    documents,
    drawing,
    exportFormats,
    images,
    jobs,
    keybindings,
    layerTools,
    luts,
    portraitFocus,
    previewCopies,
    realtime,
    renders,
    results,
    runs,
    textScript,
    users,
    webhooks,
    workflowRenders,
    workflows,
  } = api
  // Only these answer someone who is not signed in.
  const { apiDocument, auth } = open
  return open.router({
    apiDocument: {
      get: apiDocument.get.handler(() => handlers.apiDocument.get()),
    },
    activity: {
      list: activity.list.handler(({ context: { actor }, input }) =>
        handlers.activity.list({ actor, ...input }),
      ),
    },
    agents: {
      list: agents.list.handler(({ context: { actor } }) =>
        handlers.agents.list({ actor }),
      ),
      remove: agents.remove.handler(({ context: { actor }, input }) =>
        handlers.agents.remove({ actor, ...input }),
      ),
    },
    apiKeys: {
      list: apiKeys.list.handler(({ context: { actor } }) =>
        handlers.apiKeys.list({ actor }),
      ),
      create: apiKeys.create.handler(({ context: { actor }, input }) =>
        handlers.apiKeys.create({ actor, ...input }),
      ),
      cancel: apiKeys.cancel.handler(({ context: { actor }, input }) =>
        handlers.apiKeys.cancel({ actor, ...input }),
      ),
    },
    auth: {
      options: auth.options.handler(() => handlers.auth.options()),
    },
    users: {
      me: users.me.handler(({ context: { actor } }) =>
        handlers.users.me({ actor }),
      ),
    },
    aiModels: {
      file: aiModels.file.handler(({ input }) =>
        handlers.onnxModels.file(input),
      ),
    },
    aiTools: { list: aiTools.list.handler(() => handlers.aiTools.list()) },
    credits: { list: credits.list.handler(() => handlers.credits.list()) },
    exportFormats: {
      list: exportFormats.list.handler(() => handlers.renders.exportFormats()),
    },
    realtime: {
      address: realtime.address.handler(() => handlers.realtime.address()),
    },
    textScript: {
      get: textScript.get.handler(({ context: { actor } }) =>
        handlers.texts.script({ actor }),
      ),
      save: textScript.save.handler(({ context: { actor }, input }) =>
        handlers.texts.saveScript({ actor, body: input }),
      ),
    },
    aiLayerTools: {
      clickSelect: aiLayerTools.clickSelect.handler(
        ({ context: { actor }, input }) =>
          handlers.clickSelect.queue({ actor, ...input }),
      ),
      previewClickSelect: aiLayerTools.previewClickSelect.handler(
        ({ context: { actor }, input }) =>
          handlers.clickSelect.preview({ actor, ...input }),
      ),
      addClickSelect: aiLayerTools.addClickSelect.handler(
        ({ context: { actor }, input }) =>
          handlers.clickSelect.add({ actor, ...input }),
      ),
      makeMask: aiLayerTools.makeMask.handler(({ context: { actor }, input }) =>
        handlers.onnxMasks.queue({ actor, ...input }),
      ),
      addMask: aiLayerTools.addMask.handler(({ context: { actor }, input }) =>
        handlers.onnxMasks.add({ actor, ...input }),
      ),
      removeObject: aiLayerTools.removeObject.handler(
        ({ context: { actor }, input }) =>
          handlers.objectRemoval.queue({ actor, ...input }),
      ),
      addFill: aiLayerTools.addFill.handler(({ context: { actor }, input }) =>
        handlers.objectRemoval.add({ actor, ...input }),
      ),
    },
    aiSteps: {
      run: aiSteps.run.handler(({ context: { actor }, input }) =>
        handlers.renders.runAiStep({ actor, ...input }),
      ),
      work: aiSteps.work.handler(({ context: { actor }, input }) =>
        handlers.browserAiSteps.work({ actor, ...input }),
      ),
      picture: aiSteps.picture.handler(({ context: { actor }, input }) =>
        handlers.browserAiSteps.picture({ actor, ...input }),
      ),
      save: aiSteps.save.handler(({ context: { actor }, input }) =>
        handlers.browserAiSteps.save({ actor, ...input }),
      ),
    },
    layerTools: {
      bucketStroke: layerTools.bucketStroke.handler(
        ({ context: { actor }, input }) =>
          handlers.paintBucket.stroke({ actor, ...input }),
      ),
      wandArea: layerTools.wandArea.handler(({ context: { actor }, input }) =>
        handlers.paintBucket.wandArea({ actor, ...input }),
      ),
      colourRangeSelection: layerTools.colourRangeSelection.handler(
        ({ context: { actor }, input }) =>
          handlers.colourRange.selection({ actor, ...input }),
      ),
      colourRangePart: layerTools.colourRangePart.handler(
        ({ context: { actor }, input }) =>
          handlers.colourRange.maskPart({ actor, ...input }),
      ),
      transparencyMask: layerTools.transparencyMask.handler(
        ({ context: { actor }, input }) =>
          handlers.transparencyMasks.mask({ actor, ...input }),
      ),
      maskAsSelection: layerTools.maskAsSelection.handler(
        ({ context: { actor }, input }) =>
          handlers.masks.asSelection({ actor, ...input }),
      ),
      maskForStep: layerTools.maskForStep.handler(
        ({ context: { actor }, input }) =>
          handlers.masks.forStep({ actor, ...input }),
      ),
      maskView: layerTools.maskView.handler(({ context: { actor }, input }) =>
        handlers.masks.view({ actor, ...input }),
      ),
      selectionOutline: layerTools.selectionOutline.handler(
        ({ context: { actor }, input }) =>
          handlers.masks.outline({ actor, ...input }),
      ),
      layerPicture: layerTools.layerPicture.handler(
        ({ context: { actor }, input }) =>
          handlers.layerPictures.picture({ actor, ...input }),
      ),
    },
    portraitFocus: {
      workOutDepth: portraitFocus.workOutDepth.handler(
        ({ context: { actor }, input }) =>
          handlers.portraitFocus.queueDepth({ actor, ...input }),
      ),
      addDepth: portraitFocus.addDepth.handler(
        ({ context: { actor }, input }) =>
          handlers.portraitFocus.addDepth({ actor, ...input }),
      ),
      pictureBefore: portraitFocus.pictureBefore.handler(
        ({ context: { actor }, input }) =>
          handlers.portraitFocus.pictureBefore({ actor, ...input }),
      ),
      focusAt: portraitFocus.focusAt.handler(({ context: { actor }, input }) =>
        handlers.portraitFocus.focusAt({ actor, ...input }),
      ),
      depth: portraitFocus.depth.handler(({ context: { actor }, input }) =>
        handlers.portraitFocus.depth({ actor, ...input }),
      ),
    },
    previewCopies: {
      image: previewCopies.image.handler(
        ({ context: { actor }, input, signal }) =>
          handlers.previewCopies.image({ actor, signal, ...input }),
      ),
      imageTile: previewCopies.imageTile.handler(
        ({ context: { actor }, input, signal }) =>
          handlers.previewCopies.imageTile({ actor, signal, ...input }),
      ),
      result: previewCopies.result.handler(
        ({ context: { actor }, input, signal }) =>
          handlers.previewCopies.result({ actor, signal, ...input }),
      ),
      resultTile: previewCopies.resultTile.handler(
        ({ context: { actor }, input, signal }) =>
          handlers.previewCopies.resultTile({ actor, signal, ...input }),
      ),
    },
    renders: {
      preview: renders.preview.handler(({ context: { actor }, input }) =>
        handlers.renders.preview({ actor, ...input }),
      ),
      pictureTiles: renders.pictureTiles.handler(
        ({ context: { actor }, input }) =>
          handlers.renders.pictureTiles({ actor, ...input }),
      ),
      thumbnails: renders.thumbnails.handler(({ context: { actor }, input }) =>
        handlers.renders.thumbnails({ actor, ...input }),
      ),
      export: renders.export.handler(({ context: { actor }, input }) =>
        handlers.renders.export({ actor, ...input }),
      ),
      clearUnused: renders.clearUnused.handler(
        ({ context: { actor }, input }) =>
          handlers.renders.clearUnused({ actor, ...input }),
      ),
      render: renders.render.handler(({ context: { actor }, input }) =>
        handlers.renders.render({ actor, ...input }),
      ),
      picture: renders.picture.handler(({ context: { actor }, input }) =>
        handlers.renders.picture({ actor, ...input }),
      ),
      tile: renders.tile.handler(({ context: { actor }, input }) =>
        handlers.renders.tile({ actor, ...input }),
      ),
    },
    results: {
      list: results.list.handler(({ context: { actor }, input }) =>
        handlers.results.list({ actor, ...input }),
      ),
      usage: results.usage.handler(({ context: { actor } }) =>
        handlers.results.usage({ actor }),
      ),
      file: results.file.handler(({ context: { actor }, input }) =>
        handlers.results.file({ actor, ...input }),
      ),
      delete: results.delete.handler(({ context: { actor }, input }) =>
        handlers.results.delete({ actor, ...input }),
      ),
    },
    workflowRenders: {
      preview: workflowRenders.preview.handler(
        ({ context: { actor }, input }) =>
          handlers.renders.workflowPreview({ actor, ...input }),
      ),
      pictureTiles: workflowRenders.pictureTiles.handler(
        ({ context: { actor }, input }) =>
          handlers.renders.workflowPictureTiles({ actor, ...input }),
      ),
      thumbnails: workflowRenders.thumbnails.handler(
        ({ context: { actor }, input }) =>
          handlers.renders.workflowThumbnails({ actor, ...input }),
      ),
      render: workflowRenders.render.handler(({ context: { actor }, input }) =>
        handlers.renders.workflowRender({ actor, ...input }),
      ),
      picture: workflowRenders.picture.handler(
        ({ context: { actor }, input }) =>
          handlers.renders.workflowPicture({ actor, ...input }),
      ),
      tile: workflowRenders.tile.handler(({ context: { actor }, input }) =>
        handlers.renders.workflowTile({ actor, ...input }),
      ),
    },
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
      fromImages: documents.fromImages.handler(
        ({ context: { actor }, input, signal }) =>
          handlers.chosenImages.documents({ actor, signal, ...input }),
      ),
      inputLayers: documents.inputLayers.handler(
        ({ context: { actor }, input }) =>
          handlers.createFrom.inputLayers({ actor, ...input }),
      ),
      embeddedLayer: documents.embeddedLayer.handler(
        ({ context: { actor }, input }) =>
          handlers.createFrom.documentLayer({ actor, ...input }),
      ),
      exportLut: documents.exportLut.handler(({ context: { actor }, input }) =>
        handlers.lutExports.document({ actor, ...input }),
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
    images: {
      list: images.list.handler(({ context: { actor }, input }) =>
        handlers.sources.list({ actor, ...input }),
      ),
      upload: images.upload.handler(({ context: { actor }, input }) =>
        handlers.sources.upload({ actor, ...input }),
      ),
      search: images.search.handler(({ context: { actor }, input, signal }) =>
        handlers.search.search({ actor, signal, ...input }),
      ),
      searchWaiting: images.searchWaiting.handler(({ context: { actor } }) =>
        handlers.search.waiting({ actor }),
      ),
      lookUp: images.lookUp.handler(({ context: { actor }, input }) =>
        handlers.sources.lookUp({ actor, ...input }),
      ),
      delete: images.delete.handler(({ context: { actor }, input, signal }) =>
        handlers.sources.delete({ actor, signal, ...input }),
      ),
      get: images.get.handler(({ context: { actor }, input }) =>
        handlers.sources.get({ actor, ...input }),
      ),
      file: images.file.handler(({ context: { actor }, input }) =>
        handlers.sources.file({ actor, ...input }),
      ),
      usage: images.usage.handler(({ context: { actor }, input }) =>
        handlers.sources.usage({ actor, ...input }),
      ),
      similar: images.similar.handler(({ context: { actor }, input }) =>
        handlers.search.similar({ actor, ...input }),
      ),
      writeCaption: images.writeCaption.handler(
        ({ context: { actor }, input }) =>
          handlers.captions.write({ actor, ...input }),
      ),
      caption: images.caption.handler(({ context: { actor }, input }) =>
        handlers.captions.get({ actor, ...input }),
      ),
      text: images.text.handler(({ context: { actor }, input }) =>
        handlers.texts.get({ actor, ...input }),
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
    luts: {
      list: luts.list.handler(({ context: { actor }, input }) =>
        handlers.luts.list({ actor, ...input }),
      ),
      import: luts.import.handler(({ context: { actor }, input }) =>
        handlers.luts.import({ actor, ...input }),
      ),
      standard: luts.standard.handler(({ context: { actor }, input }) =>
        handlers.luts.standard({ actor, ...input }),
      ),
      categories: luts.categories.handler(() => handlers.luts.categories()),
      lookUp: luts.lookUp.handler(({ context: { actor }, input }) =>
        handlers.luts.lookUp({ actor, ...input }),
      ),
      delete: luts.delete.handler(({ context: { actor }, input }) =>
        handlers.luts.delete({ actor, ...input }),
      ),
      file: luts.file.handler(({ context: { actor }, input }) =>
        handlers.luts.file({ actor, ...input }),
      ),
      usage: luts.usage.handler(({ context: { actor }, input }) =>
        handlers.luts.usage({ actor, ...input }),
      ),
      recipe: luts.recipe.handler(({ context: { actor }, input }) =>
        handlers.recipes.get({ actor, ...input }),
      ),
      changeRecipe: luts.changeRecipe.handler(({ context: { actor }, input }) =>
        handlers.recipes.change({ actor, ...input }),
      ),
      undoRecipe: luts.undoRecipe.handler(({ context: { actor }, input }) =>
        handlers.recipes.undo({ actor, ...input }),
      ),
      redoRecipe: luts.redoRecipe.handler(({ context: { actor }, input }) =>
        handlers.recipes.redo({ actor, ...input }),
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
    webhooks: {
      list: webhooks.list.handler(({ context: { actor } }) =>
        handlers.webhooks.list({ actor }),
      ),
      create: webhooks.create.handler(({ context: { actor }, input }) =>
        handlers.webhooks.create({ actor, ...input }),
      ),
      remove: webhooks.remove.handler(({ context: { actor }, input }) =>
        handlers.webhooks.remove({ actor, ...input }),
      ),
      turnOn: webhooks.turnOn.handler(({ context: { actor }, input }) =>
        handlers.webhooks.turnOn({ actor, ...input }),
      ),
      test: webhooks.test.handler(({ context: { actor }, input }) =>
        handlers.webhooks.test({ actor, ...input }),
      ),
      deliveries: webhooks.deliveries.handler(({ context: { actor }, input }) =>
        handlers.webhooks.deliveries({ actor, ...input }),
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
      run: workflows.run.handler(({ context: { actor }, input, signal }) =>
        handlers.chosenImages.run({ actor, signal, ...input }),
      ),
      addImages: workflows.addImages.handler(
        ({ context: { actor }, input, signal }) =>
          handlers.chosenImages.addToWorkflow({ actor, signal, ...input }),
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
