import type { Knex } from 'knex'

import type { WorkerPool } from '@/features/ai/ai-tools'

import os from 'node:os'
import path from 'node:path'

import { ONNX_MODELS_ROOT } from '@/lib/ai/onnx-models'
import {
  textReadingManifest,
  textScriptChoices,
} from '@/lib/ai/text-reading-catalogue'

import {
  AiToolRegistry,
  clickSelectEntry,
  denoiseEntry,
  colouriseEntry,
  deblurEntry,
  lowLightEntry,
  faceRestoreEntry,
  objectRemovalEntry,
  depthMapEntry,
  skySelectionEntry,
  personSelectionEntry,
  faceSelectionEntry,
  saliencyEntry,
  removeBackgroundEntry,
  upscaleEntry,
} from '../ai/ai-tool-registry.ts'
import type { AiEngine, AiStepEngine } from '../ai/ai-engine.ts'
import { ColouriseEngine } from '../ai/colourise-engine.ts'
import { DeblurEngine } from '../ai/deblur-engine.ts'
import { LowLightEngine } from '../ai/low-light-engine.ts'
import { DenoiseEngine } from '../ai/denoise-engine.ts'
import { FaceRestoreEngine } from '../ai/face-restore-engine.ts'
import { InpaintEngine } from '../ai/inpaint-engine.ts'
import { OnnxEngine } from '../ai/onnx-engine.ts'
import { SegmentEngine } from '../ai/segment-engine.ts'
import { UpscaylCliEngine } from '../ai/upscayl-cli-engine.ts'
import { OnnxCaptionEngine } from '../ai/caption-engine.ts'
import { OnnxTextReadingEngine } from '../ai/text-reading-engine.ts'
import type { TextReadingEngine } from '../ai/text-reading-engine.ts'
import type { CaptionEngine } from '../ai/caption-engine.ts'
import { OnnxSearchEngine } from '../ai/search-engine.ts'
import type { SearchEngine } from '../ai/search-engine.ts'
import {
  renderCacheDir,
  lutsDir,
  resultsDir,
  sourcesDir,
  workDir,
} from '../config/config.ts'
import { threadsPerCpuWorker } from '../worker/worker-environment.ts'
import type { Config } from '../config/config.ts'
import { PostgresDocumentDao } from '../dao/postgres/document-dao.ts'
import type { JobDao } from '../dao/job-dao.ts'
import { PostgresJobDao } from '../dao/postgres/job-dao.ts'
import { PostgresResultDao } from '../dao/postgres/result-dao.ts'
import { PostgresCaptionDao } from '../dao/postgres/caption-dao.ts'
import { PostgresTextDao } from '../dao/postgres/text-dao.ts'
import { PostgresSearchDao } from '../dao/postgres/search-dao.ts'
import { PostgresSourceDao } from '../dao/postgres/source-dao.ts'
import { PostgresLutDao } from '../dao/postgres/lut-dao.ts'
import { LutExportService } from '../services/lut-export-service.ts'
import { LutService } from '../services/lut-service.ts'
import { PostgresWorkflowDao } from '../dao/postgres/workflow-dao.ts'
import type { Clock, IdGenerator } from '../domain/clock.ts'
import type { Logger } from '../http/logger.ts'
import { AnnouncedJobDao } from '../jobs/announced-job-dao.ts'
import { AiLayerHandler } from '../jobs/handlers/ai-layer-handler.ts'
import { AiMaskHandler } from '../jobs/handlers/ai-mask-handler.ts'
import { AiMaskPreviewHandler } from '../jobs/handlers/ai-mask-preview-handler.ts'
import { AiStepHandler } from '../jobs/handlers/ai-step-handler.ts'
import { ExportHandler } from '../jobs/handlers/export-handler.ts'
import { PreviewCopyHandler } from '../jobs/handlers/preview-copy-handler.ts'
import { PreviewHandler } from '../jobs/handlers/preview-handler.ts'
import {
  SearchPicturesHandler,
  SearchTextHandler,
} from '../jobs/handlers/search-handlers.ts'
import { RunItemHandler } from '../jobs/handlers/run-item-handler.ts'
import { ThumbnailHandler } from '../jobs/handlers/thumbnail-handler.ts'
import { WorkflowPreviewHandler } from '../jobs/handlers/workflow-preview-handler.ts'
import { WorkflowThumbnailHandler } from '../jobs/handlers/workflow-thumbnail-handler.ts'
import { JobKind } from '../jobs/job-types.ts'
import type { JobRecord } from '../jobs/job-types.ts'
import { Scheduler } from '../jobs/scheduler.ts'
import type { ChangePublisher } from '../realtime/change-publisher.ts'
import { DocumentPlanner } from '../render/document-planner.ts'
import { WorkflowPlanner } from '../render/workflow-planner.ts'
import { DocumentService } from '../services/document-service.ts'
import { MaskPartPlacer } from '../services/mask-part-placer.ts'
import { MatteMasks } from '../services/matte-masks.ts'
import { ObjectFills } from '../services/object-fills.ts'
import { PortraitDepths } from '../services/portrait-depths.ts'
import { BrowserAiSteps } from '../services/browser-ai-steps.ts'
import { PortraitDepthHandler } from '../jobs/handlers/portrait-depth-handler.ts'
import { JobService } from '../services/job-service.ts'
import { SourceService } from '../services/source-service.ts'
import { SharpImageInspector } from '../tools/image-inspector.ts'
import {
  PREVIEW_COPY_WAIT_MS,
  PreviewCopyService,
} from '../services/preview-copy-service.ts'
import { ResultService } from '../services/result-service.ts'
import { SEARCH_WAIT_MS, SearchService } from '../services/search-service.ts'
import { CaptionService } from '../services/caption-service.ts'
import { CaptionPicturesHandler } from '../jobs/handlers/caption-handlers.ts'
import { ReadTextHandler } from '../jobs/handlers/text-handlers.ts'
import { TextReadingService } from '../services/text-reading-service.ts'
import { UsedItems } from '../services/used-items.ts'
import { WorkflowService } from '../services/workflow-service.ts'
import { SharpImageEngine } from '../tools/image-engine.ts'
import type { ImageEngine } from '../tools/image-engine.ts'
import { FilePaintCheckpoints } from '../tools/paint-checkpoints.ts'
import { FileRenderStore } from '../tools/render-store.ts'
import { FileResultStore } from '../tools/result-store.ts'
import { LUT_PREVIEW_SAMPLE } from '../tools/lut-preview.ts'
import { FileSourceStore } from '../tools/source-store.ts'
import { STANDARD_CATALOGUE } from '../tools/standard-catalogue.ts'
import type { SourceStore } from '../tools/source-store.ts'
import {
  STANDARD_LUTS_ROOT,
  StandardLutStore,
} from '../tools/standard-lut-store.ts'

export type JobCoreDeps = {
  config: Config
  database: Knex
  clock: Clock
  ids: IdGenerator
  logger: Logger
  changes: ChangePublisher
  /** Sharp unless a test stands in for it. */
  imageEngine?: ImageEngine
  /** Upscayl unless a test stands in for it. */
  aiEngine?: AiStepEngine
  /** ONNX Runtime, for Remove background, unless a test stands in for it. */
  maskEngine?: AiEngine
  /** SAM 2 on ONNX Runtime, for Click to select, unless a test stands in for it. */
  segmentEngine?: AiEngine
  /** LaMa on ONNX Runtime, for Object removal, unless a test stands in for it. */
  inpaintEngine?: AiEngine
  /** SCUNet on ONNX Runtime, for Denoise, unless a test stands in for it. */
  denoiseEngine?: AiStepEngine
  /** RestoreFormer++ and YuNet on ONNX Runtime, for Face restoration, unless a test stands in for them. */
  faceRestoreEngine?: AiStepEngine
  /** DDColor on ONNX Runtime, for Colourise, unless a test stands in for it. */
  colouriseEngine?: AiStepEngine
  /** Restormer on ONNX Runtime, for Deblur, unless a test stands in for it. */
  deblurEngine?: AiStepEngine
  /** HVI-CIDNet on ONNX Runtime, for Low-light enhance, unless a test stands in for it. */
  lowLightEngine?: AiStepEngine
  /** SigLIP 2 on ONNX Runtime on the CPU, for search by meaning, unless a test stands in for it. */
  searchEngine?: SearchEngine
  /** Florence-2 base on ONNX Runtime on the CPU, for captions, unless a test stands in for it. */
  captionEngine?: CaptionEngine
  /** PaddleOCR on ONNX Runtime on the CPU, for text reading, unless a test stands in for it. */
  textEngine?: TextReadingEngine
  /** How many Jobs of each pool this process runs at once; a pool with none is never run here. */
  slots: Readonly<Record<WorkerPool, number>>
  /** Told after Jobs are queued here, for processes that run them elsewhere (the web server's workers). */
  onQueued?: (jobs: ReadonlyArray<JobRecord>) => void
}

/** What runs Jobs, and what queuing and finishing them needs: shared by the web server, the CLI and the workers. */
export type JobCore = {
  daos: {
    sources: PostgresSourceDao
    luts: PostgresLutDao
    documents: PostgresDocumentDao
    results: PostgresResultDao
    jobs: JobDao
    workflows: PostgresWorkflowDao
    search: PostgresSearchDao
    captions: PostgresCaptionDao
    texts: PostgresTextDao
  }
  stores: {
    sources: FileSourceStore
    luts: SourceStore
    results: FileResultStore
    renders: FileRenderStore
  }
  results: ResultService
  previewCopies: PreviewCopyService
  /** Search by meaning: the library's pictures worked out by CPU workers, and found by text or by a picture (AI tools decisions 77 to 84). */
  search: SearchService
  /** The search models, loaded in this process when a job first needs them; closed with the app. */
  searchEngine: SearchEngine
  /** Captions: each library picture captioned by a CPU worker, and edited by its owner (AI tools decisions 85 to 90). */
  captions: CaptionService
  /** The caption model, loaded in this process when a job first needs it; closed with the app. */
  captionEngine: CaptionEngine
  /** Text reading: the text in each library picture read by a CPU worker in its owner's script (AI tools decisions 92 to 98). */
  texts: TextReadingService
  /** The text reading models, loaded in this process when a job first needs them; closed with the app. */
  textEngine: TextReadingEngine
  usedItems: UsedItems
  /** The library, which AI mask tools save their mattes to (AI tools decision 5). */
  sources: SourceService
  /** The LUTs in each person's library (LUT decision 6). */
  luts: LutService
  /** Bakes a document's colour steps into a LUT (LUT decisions 1 to 4). */
  lutExports: LutExportService
  /** Documents, which AI mask tools change as their owner (AI tools decision 5). */
  documents: DocumentService
  /** Makes mask parts from greys worked out on a pixel layer: Color Range's and AI mattes. */
  maskParts: MaskPartPlacer
  /** Adds AI mattes to masks, from the GPU worker or the browser (AI tools decision 5). */
  mattes: MatteMasks
  /** Adds Object removal's fills as new pixel layers, from the GPU worker or the browser (AI tools decision 19). */
  fills: ObjectFills
  /** Works out and keeps the depths of Portrait focus steps, from the GPU worker or the browser (AI tools decisions 25 and 28). */
  portraitDepths: PortraitDepths
  aiTools: AiToolRegistry
  planner: DocumentPlanner
  workflowPlanner: WorkflowPlanner
  jobs: JobService
  workflows: WorkflowService
  /** AI steps worked out in the browser: the picture before the step, and its result kept as the step's Result (AI tools decision 38). */
  browserAiSteps: BrowserAiSteps
  /** Takes Jobs from the shared queue. Not running until it is started. */
  scheduler: Scheduler
}

/** How many Jobs may run together with `job`: the configured size, lowered by the AI tool if it asks. */
function batchLimitOf(
  job: JobRecord,
  registry: AiToolRegistry,
  configured: number,
): number {
  const { payload } = job
  if (
    (payload.kind === JobKind.AiStep ||
      payload.kind === JobKind.RunItem ||
      payload.kind === JobKind.AiMask ||
      payload.kind === JobKind.AiMaskPreview ||
      payload.kind === JobKind.AiLayer ||
      payload.kind === JobKind.PortraitDepth) &&
    payload.tool !== undefined
  ) {
    return Math.min(
      configured,
      registry.get(payload.tool).maxBatch ?? configured,
    )
  }
  return configured
}

function buildDaos(database: Knex, changes: ChangePublisher): JobCore['daos'] {
  return {
    sources: new PostgresSourceDao(database),
    luts: new PostgresLutDao(database),
    documents: new PostgresDocumentDao(database),
    results: new PostgresResultDao(database),
    jobs: new AnnouncedJobDao(new PostgresJobDao(database), changes),
    workflows: new PostgresWorkflowDao(database),
    search: new PostgresSearchDao(database),
    captions: new PostgresCaptionDao(database),
    texts: new PostgresTextDao(database),
  }
}

function buildStores(config: Config): JobCore['stores'] {
  return {
    sources: new FileSourceStore(sourcesDir(config)),
    results: new FileResultStore(resultsDir(config)),
    luts: new StandardLutStore(
      new FileSourceStore(lutsDir(config)),
      path.resolve(STANDARD_LUTS_ROOT),
      new Map(
        STANDARD_CATALOGUE.luts.map((lut) => [lut.contentHash, lut.file]),
      ),
    ),
    renders: new FileRenderStore(
      renderCacheDir(config),
      config.renderCacheBytes,
    ),
  }
}

type Parts = Omit<JobCore, 'scheduler'> & { imageEngine: ImageEngine }

function buildHandlers(
  deps: JobCoreDeps,
  parts: Parts,
): ConstructorParameters<typeof Scheduler>[0]['handlers'] {
  const { config, logger, changes } = deps
  const { daos, stores, imageEngine: engine, planner, results } = parts
  const rendering = { planner, renders: stores.renders, engine, logger }
  const diagrams = {
    ...rendering,
    workflows: daos.workflows,
    workflowPlanner: parts.workflowPlanner,
  }
  const workRoot = workDir(config)
  return {
    [JobKind.Preview]: new PreviewHandler(rendering),
    [JobKind.Thumbnail]: new ThumbnailHandler(rendering),
    [JobKind.WorkflowThumbnail]: new WorkflowThumbnailHandler(diagrams),
    [JobKind.WorkflowPreview]: new WorkflowPreviewHandler(diagrams),
    [JobKind.Export]: new ExportHandler({
      captions: daos.captions,
      planner,
      engine,
      results,
      workRoot,
      logger,
    }),
    [JobKind.AiStep]: new AiStepHandler({
      planner,
      engine,
      registry: parts.aiTools,
      results,
      workRoot,
      logger,
      usedItems: parts.usedItems,
      changes,
    }),
    [JobKind.AiMask]: new AiMaskHandler({
      mattes: parts.mattes,
      registry: parts.aiTools,
      workRoot,
      logger,
    }),
    [JobKind.AiLayer]: new AiLayerHandler({
      fills: parts.fills,
      registry: parts.aiTools,
      workRoot,
      logger,
    }),
    [JobKind.PortraitDepth]: new PortraitDepthHandler({
      depths: parts.portraitDepths,
      registry: parts.aiTools,
      workRoot,
      logger,
    }),
    [JobKind.AiMaskPreview]: new AiMaskPreviewHandler({
      mattes: parts.mattes,
      registry: parts.aiTools,
      renders: stores.renders,
      workRoot,
      logger,
    }),
    [JobKind.PreviewCopy]: new PreviewCopyHandler({
      sources: daos.sources,
      sourceStore: stores.sources,
      results,
      renders: stores.renders,
      engine,
      logger,
    }),
    [JobKind.SearchPictures]: new SearchPicturesHandler({
      sources: daos.sources,
      sourceStore: stores.sources,
      search: daos.search,
      engine: parts.searchEngine,
      changes,
      clock: deps.clock,
      logger,
    }),
    [JobKind.CaptionPictures]: new CaptionPicturesHandler({
      sources: daos.sources,
      sourceStore: stores.sources,
      captions: daos.captions,
      engine: parts.captionEngine,
      changes,
      clock: deps.clock,
      logger,
    }),
    [JobKind.ReadText]: new ReadTextHandler({
      sources: daos.sources,
      sourceStore: stores.sources,
      texts: daos.texts,
      engine: parts.textEngine,
      defaultScript: textReadingManifest().defaultScript,
      changes,
      clock: deps.clock,
      logger,
    }),
    [JobKind.SearchText]: new SearchTextHandler({
      engine: parts.searchEngine,
      logger,
    }),
    [JobKind.RunItem]: new RunItemHandler({
      captions: daos.captions,
      workflows: daos.workflows,
      documents: daos.documents,
      sources: daos.sources,
      sourceStore: stores.sources,
      luts: daos.luts,
      lutStore: stores.luts,
      renders: stores.renders,
      engine,
      registry: parts.aiTools,
      results,
      jobs: parts.jobs,
      workRoot,
      logger,
    }),
  }
}

/** The services that queue and finish Jobs, and the scheduler that runs them in this process. */
export function buildJobCore(deps: JobCoreDeps): JobCore {
  const { config, clock, ids, logger, changes } = deps
  const daos = buildDaos(deps.database, changes)
  const stores = buildStores(config)
  let scheduler: Scheduler | undefined
  const jobs = new JobService({
    jobs: daos.jobs,
    clock,
    ids,
    maxWaitingPerUser: config.maxWaitingJobsPerUser,
    onQueued: (queued) => {
      scheduler?.wake()
      deps.onQueued?.(queued)
    },
  })
  const previewCopies = new PreviewCopyService({
    sources: daos.sources,
    results: daos.results,
    jobs,
    jobDao: daos.jobs,
    renders: stores.renders,
    logger,
    waitMs: PREVIEW_COPY_WAIT_MS,
  })
  const modelThreads = threadsPerCpuWorker(
    os.availableParallelism(),
    config.cpuWorkers,
  )
  const searchEngine =
    deps.searchEngine ??
    new OnnxSearchEngine({
      modelsRoot: path.resolve(ONNX_MODELS_ROOT),
      threads: modelThreads,
    })
  const search = new SearchService({
    sources: daos.sources,
    search: daos.search,
    captions: daos.captions,
    texts: daos.texts,
    jobs,
    jobDao: daos.jobs,
    model: searchEngine.model.name,
    logger,
    waitMs: SEARCH_WAIT_MS,
  })
  const captionEngine =
    deps.captionEngine ??
    new OnnxCaptionEngine({
      modelsRoot: path.resolve(ONNX_MODELS_ROOT),
      threads: modelThreads,
    })
  const captions = new CaptionService({
    sources: daos.sources,
    captions: daos.captions,
    jobs,
    jobDao: daos.jobs,
    model: captionEngine.model.name,
    changes,
    clock,
    logger,
  })
  const textEngine =
    deps.textEngine ??
    new OnnxTextReadingEngine({
      modelsRoot: path.resolve(ONNX_MODELS_ROOT),
      threads: modelThreads,
    })
  const texts = new TextReadingService({
    sources: daos.sources,
    texts: daos.texts,
    jobs,
    jobDao: daos.jobs,
    scripts: textScriptChoices(),
    defaultScript: textReadingManifest().defaultScript,
    changes,
    clock,
    logger,
  })
  const results = new ResultService({
    results: daos.results,
    store: stores.results,
    clock,
    ids,
    maxBytesPerUser: config.maxResultBytesPerUser,
    changes,
    previewCopies,
  })
  const usedItems = new UsedItems({
    documents: daos.documents,
    workflows: daos.workflows,
  })
  const sources = new SourceService({
    sources: daos.sources,
    documents: daos.documents,
    workflows: daos.workflows,
    store: stores.sources,
    inspector: new SharpImageInspector(),
    clock,
    ids,
    maxUploadBytes: config.maxUploadBytes,
    changes,
    previewCopies,
    newPictures: [search, captions, texts],
  })
  const luts = new LutService({
    luts: daos.luts,
    documents: daos.documents,
    workflows: daos.workflows,
    store: stores.luts,
    clock,
    ids,
    maxUploadBytes: config.maxUploadBytes,
    changes,
    previewSample: path.resolve(LUT_PREVIEW_SAMPLE),
    catalogue: STANDARD_CATALOGUE,
  })
  const documents = new DocumentService({
    luts: daos.luts,
    documents: daos.documents,
    sources: daos.sources,
    clock,
    ids,
    cleanup: results,
    changes,
    usedItems,
    strokeByteLimit: config.maxStrokeBytesPerUser,
    depthByteLimit: config.maxDepthBytesPerUser,
  })
  const maskParts = new MaskPartPlacer({
    documents: daos.documents,
    sources: daos.sources,
    sourceStore: stores.sources,
    library: sources,
  })
  const mattes = new MatteMasks({ placer: maskParts, documents })
  const fills = new ObjectFills({
    placer: maskParts,
    documents,
    library: sources,
  })
  const onnxEngine =
    deps.maskEngine ??
    new OnnxEngine({
      modelsRoot: path.resolve(ONNX_MODELS_ROOT),
      device: config.onnxDevice,
    })
  const aiTools = new AiToolRegistry([
    upscaleEntry(
      deps.aiEngine ?? new UpscaylCliEngine({ workRoot: workDir(config) }),
    ),
    denoiseEntry(
      deps.denoiseEngine ??
        new DenoiseEngine({
          modelsRoot: path.resolve(ONNX_MODELS_ROOT),
          device: config.onnxDevice,
        }),
    ),
    faceRestoreEntry(
      deps.faceRestoreEngine ??
        new FaceRestoreEngine({
          modelsRoot: path.resolve(ONNX_MODELS_ROOT),
          device: config.onnxDevice,
        }),
    ),
    colouriseEntry(
      deps.colouriseEngine ??
        new ColouriseEngine({
          modelsRoot: path.resolve(ONNX_MODELS_ROOT),
          device: config.onnxDevice,
        }),
    ),
    deblurEntry(
      deps.deblurEngine ??
        new DeblurEngine({
          modelsRoot: path.resolve(ONNX_MODELS_ROOT),
          device: config.onnxDevice,
        }),
    ),
    lowLightEntry(
      deps.lowLightEngine ??
        new LowLightEngine({
          modelsRoot: path.resolve(ONNX_MODELS_ROOT),
          device: config.onnxDevice,
        }),
    ),
    removeBackgroundEntry(onnxEngine),
    depthMapEntry(onnxEngine),
    skySelectionEntry(onnxEngine),
    personSelectionEntry(onnxEngine),
    faceSelectionEntry(onnxEngine),
    saliencyEntry(onnxEngine),
    clickSelectEntry(
      deps.segmentEngine ??
        new SegmentEngine({
          modelsRoot: path.resolve(ONNX_MODELS_ROOT),
          device: config.onnxDevice,
        }),
    ),
    objectRemovalEntry(
      deps.inpaintEngine ??
        new InpaintEngine({
          modelsRoot: path.resolve(ONNX_MODELS_ROOT),
          device: config.onnxDevice,
        }),
    ),
  ])
  const planner = new DocumentPlanner({
    documents: daos.documents,
    workflows: daos.workflows,
    sources: daos.sources,
    sourceStore: stores.sources,
    renders: stores.renders,
    luts: daos.luts,
    lutStore: stores.luts,
    results,
  })
  const workflowPlanner = new WorkflowPlanner({
    documents: daos.documents,
    workflows: daos.workflows,
    sources: daos.sources,
    sourceStore: stores.sources,
    renders: stores.renders,
    luts: daos.luts,
    lutStore: stores.luts,
  })
  const workflows = new WorkflowService({
    luts: daos.luts,
    workflows: daos.workflows,
    sources: daos.sources,
    jobs,
    jobDao: daos.jobs,
    registry: aiTools,
    clock,
    ids,
    workRoot: workDir(config),
    results,
    changes,
    usedItems,
  })
  const imageEngine =
    deps.imageEngine ??
    new SharpImageEngine(new FilePaintCheckpoints(stores.renders))
  const lutExports = new LutExportService({
    documents: daos.documents,
    planner,
    engine: imageEngine,
    luts,
    workRoot: workDir(config),
  })
  const portraitDepths = new PortraitDepths({
    documents,
    documentDao: daos.documents,
    planner,
    engine: imageEngine,
    workRoot: workDir(config),
  })
  const browserAiSteps = new BrowserAiSteps({
    documentDao: daos.documents,
    planner,
    engine: imageEngine,
    results,
    usedItems,
    changes: deps.changes,
    workRoot: workDir(config),
  })
  const parts: Parts = {
    daos,
    stores,
    results,
    previewCopies,
    search,
    searchEngine,
    captions,
    captionEngine,
    texts,
    textEngine,
    usedItems,
    sources,
    luts,
    lutExports,
    documents,
    maskParts,
    mattes,
    fills,
    portraitDepths,
    browserAiSteps,
    aiTools,
    planner,
    workflowPlanner,
    jobs,
    workflows,
    imageEngine,
  }
  scheduler = new Scheduler({
    jobs: daos.jobs,
    clock,
    logger,
    slots: deps.slots,
    groupSharePercent: config.groupSharePercent,
    batchLimit: (job) => batchLimitOf(job, aiTools, config.aiBatchSize),
    onFinished: (job) => workflows.onJobFinished(job),
    handlers: buildHandlers(deps, parts),
  })
  const { imageEngine: _engine, ...core } = parts
  return { ...core, scheduler }
}
