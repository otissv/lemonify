import path from 'node:path'

import type { Knex } from 'knex'

import { WorkerPool } from '@/features/ai/ai-tools'
import { ActivityAction } from '@/features/activity/activity'
import type { ApiDocument } from '@/features/api-docs/api-document-contract'

import type { AiEngine, AiStepEngine } from './ai/ai-engine.ts'
import type { AuthGateway } from './auth/auth-gateway.ts'
import { keyFor, resolveAuthSecret } from './auth/auth-secret.ts'
import { BetterAuthGateway } from './auth/better-auth-gateway.ts'
import type { BetterAuthGatewayOptions } from './auth/better-auth-gateway.ts'
import { channelSocketPath, workDir } from './config/config.ts'
import type { Config } from './config/config.ts'
import { connectDatabase, prepareDataDirectories } from './compose/database.ts'
import { buildJobCore } from './compose/job-core.ts'
import { mcpAddress } from './auth/agent-plugins.ts'
import type { AlertStateDao } from './dao/alert-state-dao.ts'
import type { JobStatisticsDao } from './dao/job-statistics-dao.ts'
import { PostgresAlertStateDao } from './dao/postgres/alert-state-dao.ts'
import { PostgresJobStatisticsDao } from './dao/postgres/job-statistics-dao.ts'
import { PostgresAgentAccessDao } from './dao/postgres/agent-access-dao.ts'
import { PostgresApiKeyDao } from './dao/postgres/api-key-dao.ts'
import { PostgresDatabaseIdentityDao } from './dao/postgres/database-identity-dao.ts'
import { PostgresKeybindingDao } from './dao/postgres/keybinding-dao.ts'
import { PostgresMaintenanceLockDao } from './dao/postgres/maintenance-lock-dao.ts'
import { PostgresIdempotencyDao } from './dao/postgres/idempotency-dao.ts'
import { PostgresUserDao } from './dao/postgres/user-dao.ts'
import { PostgresWebhookDao } from './dao/postgres/webhook-dao.ts'
import { systemClock, uuidGenerator } from './domain/clock.ts'
import type { Clock, IdGenerator } from './domain/clock.ts'
import { repeat } from './domain/repeating.ts'
import type { Repeating } from './domain/repeating.ts'
import { ResendEmailSender } from './email/email-sender.ts'
import type { EmailSender } from './email/email-sender.ts'
import { consoleLogger } from './http/logger.ts'
import type { Handlers } from './handlers/handlers.ts'
import { ActivityHandler } from './handlers/activity-handler.ts'
import { AgentAccessHandler } from './handlers/agent-access-handler.ts'
import { agentHandlers } from './handlers/agent-handlers.ts'
import type { AgentHandlers } from './handlers/agent-handlers.ts'
import { AiToolHandler } from './handlers/ai-tool-handler.ts'
import { ApiDocumentHandler } from './handlers/api-document-handler.ts'
import { ApiKeyHandler } from './handlers/api-key-handler.ts'
import { AuthHandler } from './handlers/auth-handler.ts'
import { CaptionHandler } from './handlers/caption-handler.ts'
import { ChosenImagesHandler } from './handlers/chosen-images-handler.ts'
import { CreateFromHandler } from './handlers/create-from-handler.ts'
import { CreditHandler } from './handlers/credit-handler.ts'
import { DocumentBundleHandler } from './handlers/document-bundle-handler.ts'
import { DocumentHandler } from './handlers/document-handler.ts'
import { JobHandler } from './handlers/job-handler.ts'
import { KeybindingHandler } from './handlers/keybinding-handler.ts'
import { LutExportHandler } from './handlers/lut-export-handler.ts'
import { RecipeHandler } from './handlers/recipe-handler.ts'
import { LutHandler } from './handlers/lut-handler.ts'
import { OnnxModelHandler } from './handlers/onnx-model-handler.ts'
import { RealtimeHandler } from './handlers/realtime-handler.ts'
import { RenderHandler } from './handlers/render-handler.ts'
import { SearchHandler } from './handlers/search-handler.ts'
import { SourceHandler } from './handlers/source-handler.ts'
import { TextReadingHandler } from './handlers/text-reading-handler.ts'
import { UserHandler } from './handlers/user-handler.ts'
import { WebhookHandler } from './handlers/webhook-handler.ts'
import { WorkflowHandler } from './handlers/workflow-handler.ts'
import { BrowserAiStepHandler } from './handlers/browser-ai-step-handler.ts'
import { ClickSelectHandler } from './handlers/click-select-handler.ts'
import { ColourRangeHandler } from './handlers/colour-range-handler.ts'
import { LayerPictureHandler } from './handlers/layer-picture-handler.ts'
import { MaskHandler } from './handlers/mask-handler.ts'
import { ObjectRemovalHandler } from './handlers/object-removal-handler.ts'
import { OnnxMaskHandler } from './handlers/onnx-mask-handler.ts'
import { PaintBucketHandler } from './handlers/paint-bucket-handler.ts'
import { PortraitFocusHandler } from './handlers/portrait-focus-handler.ts'
import { PreviewCopyHandler } from './handlers/preview-copy-handler.ts'
import { ResultHandler } from './handlers/result-handler.ts'
import { TransparencyMaskHandler } from './handlers/transparency-mask-handler.ts'
import { ChannelClient } from './channel/channel-client.ts'
import type { ChangePublisher } from './realtime/change-publisher.ts'
import { RealtimeHub } from './realtime/hub.ts'
import type { HubLimits } from './realtime/hub.ts'
import { TabPublisher } from './realtime/tab-publisher.ts'
import type { Logger } from './http/logger.ts'
import type { JobRecord } from './jobs/job-types.ts'
import type { Scheduler } from './jobs/scheduler.ts'
import type { ActivityService } from './services/activity-service.ts'
import { AiToolService } from './services/ai-tool-service.ts'
import { ApiDocumentService } from './services/api-document-service.ts'
import { AgentAccessService } from './services/agent-access-service.ts'
import { agentServices } from './services/agent-services.ts'
import { ApiKeyService } from './services/api-key-service.ts'
import { AuthService } from './services/auth-service.ts'
import { ChosenImagesService } from './services/chosen-images-service.ts'
import { CreateFromService } from './services/create-from-service.ts'
import { CreditService } from './services/credit-service.ts'
import type { DocumentService } from './services/document-service.ts'
import { MaskService } from './services/mask-service.ts'
import { ColourRangeService } from './services/colour-range-service.ts'
import { TransparencyMaskService } from './services/transparency-mask-service.ts'
import { OnnxMaskService } from './services/onnx-mask-service.ts'
import { ClickSelectService } from './services/click-select-service.ts'
import { LayerPictureService } from './services/layer-picture-service.ts'
import { ObjectRemovalService } from './services/object-removal-service.ts'
import type { BrowserAiSteps } from './services/browser-ai-steps.ts'
import { OnnxModelService } from './services/onnx-model-service.ts'
import { PortraitFocusService } from './services/portrait-focus-service.ts'
import { ONNX_MODELS_ROOT } from '@/lib/ai/onnx-models'
import { PaintBucketService } from './services/paint-bucket-service.ts'
import type { JobService } from './services/job-service.ts'
import { DocumentBundleService } from './services/document-bundle-service.ts'
import { RenderService } from './services/render-service.ts'
import type { PreviewCopyService } from './services/preview-copy-service.ts'
import type { ResultService } from './services/result-service.ts'
import type { SearchService } from './services/search-service.ts'
import type { CaptionService } from './services/caption-service.ts'
import type { CaptionEngine } from './ai/caption-engine.ts'
import type { TextReadingEngine } from './ai/text-reading-engine.ts'
import type { TextReadingService } from './services/text-reading-service.ts'
import type { SearchEngine } from './ai/search-engine.ts'
import type { SourceService } from './services/source-service.ts'
import type { LutService } from './services/lut-service.ts'
import type { LutExportService } from './services/lut-export-service.ts'
import type { RecipeService } from './services/recipe-service.ts'
import { IdempotencyService } from './services/idempotency-service.ts'
import { KeybindingService } from './services/keybinding-service.ts'
import { RealtimeService } from './services/realtime-service.ts'
import { UserService } from './services/user-service.ts'
import { WebhookService } from './services/webhook-service.ts'
import type { WorkflowService } from './services/workflow-service.ts'
import type { ImageEngine } from './tools/image-engine.ts'
import { checkBucketOwner } from './storage/bucket-owner.ts'
import { SharpImageInspector } from './tools/image-inspector.ts'
import { removeOlderThan } from './tools/work-directory.ts'
import { forkWorker } from './worker/fork-worker.ts'
import type { StartWorker } from './worker/fork-worker.ts'
import { WorkerSupervisor } from './worker/supervisor.ts'
import { WebhookDeliverer } from './webhooks/webhook-deliverer.ts'
import { WebhookPoster } from './webhooks/webhook-post.ts'
import type { WebhookPost } from './webhooks/webhook-post.ts'
import { SecretBox } from './webhooks/webhook-secret.ts'

const MILLISECONDS_PER_DAY = 86_400_000
const QUESTION_KEY = 'lemonify agent questions'
const WEBHOOK_KEY = 'lemonify webhook secrets'
/** How often runs that were left unended are looked for. */
const CLOSE_RUNS_EVERY_MS = 60_000
/** How long a file with no row is left alone, so an upload that is still being recorded is never swept. */
const ORPHAN_GRACE_MS = 60 * 60 * 1000
/** Work folders of a run or batch that never finished (its process died) are removed after this long. */
const WORK_FOLDER_MAX_AGE_MS = MILLISECONDS_PER_DAY

/**
 * How many tabs one web server holds. A tab that falls this far behind in what
 * it was sent is dropped and reconnects.
 */
const REALTIME_LIMITS: HubLimits = {
  maxConnections: 2000,
  maxBufferedBytes: 1024 * 1024,
}

/** Everything the front doors (the API and the CLI) call, built once. */
export type App = {
  config: Config
  database: Knex
  auth: AuthGateway
  users: UserService
  /** What was done with each person's account. */
  activity: ActivityService
  /** The API keys people made for their own apps and scripts (decision 22 of the API design). */
  apiKeys: ApiKeyService
  /** The agents people let act for them over MCP (decision 23 of the API design). */
  agents: AgentAccessService
  /** Where people's apps are told that a job or run ended. */
  webhooks: WebhookService
  /** What describes the API to those apps and scripts. */
  apiDocument: ApiDocumentService
  sources: SourceService
  /** The LUTs in each person's library, which LUT steps look the picture up in. */
  luts: LutService
  /** Exports a document's colour steps as a LUT. */
  lutExports: LutExportService
  recipes: RecipeService
  documents: DocumentService
  /** Finds the area a paint bucket fills, from a pixel layer's own pixels. */
  paintBucket: PaintBucketService
  masks: MaskService
  /** Color Range: selections and mask parts by colour, from a pixel layer's own pixels (masks decision 13). */
  colourRange: ColourRangeService
  transparencyMasks: TransparencyMaskService
  /** Remove background: an AI matte of a pixel layer added to a step's mask (AI tools decisions 1 and 5). */
  onnxMasks: OnnxMaskService
  /** Click to select: what clicks on a pixel layer select, added to a step's mask (AI tools decisions 12 to 15). */
  clickSelect: ClickSelectService
  /** Object removal: fills an area painted on a pixel layer, added as a new pixel layer above it (AI tools decisions 16 to 20). */
  objectRemoval: ObjectRemovalService
  /** Portrait focus: a blur by depth, worked out once with the Depth map model and kept in the step (AI tools decisions 25 to 30). */
  portraitFocus: PortraitFocusService
  /** AI steps worked out in the browser, such as Denoise and Face restoration: the picture before the step, and its result kept as the step's Result (AI tools decision 38). */
  browserAiSteps: BrowserAiSteps
  /** The model files the browser runs, from the server's checked copies (AI tools decision 11). */
  onnxModels: OnnxModelService
  results: ResultService
  /** The copies of uploaded images and AI results that the browser engines render from. */
  previewCopies: PreviewCopyService
  /** Search by meaning: finds library pictures by text and by a picture (AI tools decisions 77 to 84). */
  search: SearchService
  /** Captions of library pictures, written by Florence-2 base on the CPU workers and edited by their owners (AI tools decisions 85 to 90). */
  captions: CaptionService
  /** The text read in library pictures by PaddleOCR on the CPU workers, in each person's script (AI tools decisions 92 to 98). */
  texts: TextReadingService
  renders: RenderService
  bundles: DocumentBundleService
  jobs: JobService
  workflows: WorkflowService
  /** Makes a workflow from a document and a document from a workflow. */
  createFrom: CreateFromService
  /** What is done with several library images at once. */
  chosenImages: ChosenImagesService
  keybindings: KeybindingService
  /** Does a request to the API once, however often it is sent. */
  idempotency: IdempotencyService
  /** What the API calls: one handler for each service, over the same services. */
  handlers: Handlers
  /** What the MCP tools call: handlers of their own, over the same services (decision 18 of the API design). */
  agentHandlers: AgentHandlers
  /** Signs what an agent carries back with its person's answer to a question. */
  questionKey: Uint8Array
  /** The AI tools and the models each offers. */
  aiTools: AiToolService
  /** What the queue is doing, for the metrics and the alerts. */
  jobStatistics: JobStatisticsDao
  /** The alerts about the queue that every web server shares. */
  alertStates: AlertStateDao
  /** Sends email; null when Resend is not set up. */
  email: EmailSender | null
  /** The open tabs of this web server, which the realtime server connects. */
  realtime: RealtimeHub
  /** Where the services say what changed; the web server passes on what other processes tell it here too. */
  changes: ChangePublisher
  /**
   * Takes Jobs from the shared queue in this process, for a CLI command or
   * worker. The web server's has no slots: it only fails the Jobs of
   * processes that are gone, and its worker processes run the Jobs.
   */
  /** The web server's worker processes (decision 1, worker processes); undefined in every other process. */
  workers: WorkerSupervisor | undefined
  scheduler: Scheduler
  /**
   * Starts what runs Jobs (the worker pool in the web server, this process's
   * scheduler otherwise), what sends webhooks and ends runs left unended, and
   * the cleanup, now and then daily. The start does
   * not wait for the cleanup, and one that fails is logged and tried again the
   * next day.
   */
  startBackground(): Promise<void>
  /** Removes files and Jobs nothing refers to any more. */
  runMaintenance(): Promise<void>
  close(): Promise<void>
}

/** Which process the app runs in, which decides how its changes reach open tabs (decision 4, live updates). */
export enum AppRole {
  /** The web server: the services tell its own tabs through the realtime hub. */
  WebServer = 'web-server',
  /** A worker or a CLI command: the services send their changes to the web server's socket. */
  Process = 'process',
}

/** Parts a test can replace; the real ones are built from the configuration. */
export type AppOverrides = {
  /** Which process this is; a CLI command or worker unless the web server says otherwise. */
  role?: AppRole
  auth?: AuthGateway
  imageEngine?: ImageEngine
  aiEngine?: AiStepEngine
  /** Stands in for ONNX Runtime, for Remove background and the other mask tools, and for Smart crop's U²-Net. */
  maskEngine?: AiEngine
  /** Stands in for SAM 2 on ONNX Runtime, for Click to select. */
  segmentEngine?: AiEngine
  /** Stands in for LaMa on ONNX Runtime, for Object removal. */
  inpaintEngine?: AiEngine
  /** Stands in for SCUNet on ONNX Runtime, for Denoise. */
  denoiseEngine?: AiStepEngine
  /** Stands in for RestoreFormer++ and YuNet on ONNX Runtime, for Face restoration. */
  faceRestoreEngine?: AiStepEngine
  /** Stands in for DDColor on ONNX Runtime, for Colourise. */
  colouriseEngine?: AiStepEngine
  /** Stands in for Restormer on ONNX Runtime, for Deblur. */
  deblurEngine?: AiStepEngine
  /** Stands in for HVI-CIDNet on ONNX Runtime, for Low-light enhance. */
  lowLightEngine?: AiStepEngine
  /** Stands in for SigLIP 2 on ONNX Runtime, for search by meaning. */
  searchEngine?: SearchEngine
  /** Stands in for Florence-2 base on ONNX Runtime, for captions. */
  captionEngine?: CaptionEngine
  /** Stands in for PaddleOCR on ONNX Runtime, for text reading. */
  textEngine?: TextReadingEngine
  clock?: Clock
  ids?: IdGenerator
  logger?: Logger
  /** Replaces Resend, for tests; unset, mail goes through Resend when it is configured. */
  email?: EmailSender | null
  /** Where the services say what changed; the realtime hub unless a test listens instead. */
  changes?: ChangePublisher
  /** The other web servers, which a web server tells what changed as well as its own tabs. */
  otherServers?: ChangePublisher
  /** Stands in for the apps that webhooks are sent to. */
  webhookPost?: WebhookPost
  /** Starts the web server's worker processes; forked from `src/server/worker/main.ts` unless a test stands in. */
  startWorker?: StartWorker
}

/** The web server runs no Job itself (decision 1, worker processes). */
const NO_SLOTS: Readonly<Record<WorkerPool, number>> = {
  [WorkerPool.Cpu]: 0,
  [WorkerPool.Gpu]: 0,
}

function poolsOf(jobs: ReadonlyArray<JobRecord>): Set<WorkerPool> {
  const pools = new Set<WorkerPool>()
  for (const job of jobs) pools.add(job.pool)
  return pools
}

function buildAuth(
  config: Config,
  secret: string,
  email: EmailSender | null,
  logger: Logger,
  news: Pick<BetterAuthGatewayOptions, 'onAgentApproved' | 'onSignedIn'>,
): AuthGateway {
  return new BetterAuthGateway({
    email,
    logger,
    ...news,
    database: config.database,
    secret,
    baseUrl: config.baseUrl,
    trustedOrigins: config.trustedOrigins,
  })
}

/** Loaded when it is first asked for: no other command needs the whole API. */
async function describeApi(): Promise<ApiDocument> {
  const { describeOwnApi } = await import('./api/own-api-document.ts')
  return describeOwnApi()
}

/** Opens the database, and stops unless the bucket in the settings can be used and is this database's. */
async function connectOwnStorage(config: Config): Promise<Knex> {
  const database = await connectDatabase(config.database)
  try {
    const identity = await new PostgresDatabaseIdentityDao(database).read()
    await checkBucketOwner(config.r2, identity)
    return database
  } catch (error) {
    await database.destroy()
    throw error
  }
}

/**
 * The one place that decides which implementation backs each interface. The
 * server and the CLI both call it, so they run the same services. Nothing
 * else reads the configuration.
 */
export async function createApp(
  config: Config,
  overrides: AppOverrides = {},
): Promise<App> {
  const isWebServer = overrides.role === AppRole.WebServer
  prepareDataDirectories(config)
  const database = await connectOwnStorage(config)

  const clock = overrides.clock ?? systemClock
  const ids = overrides.ids ?? uuidGenerator
  const logger = overrides.logger ?? consoleLogger
  const email =
    overrides.email !== undefined
      ? overrides.email
      : config.email === null
        ? null
        : new ResendEmailSender(config.email)
  const secret = resolveAuthSecret(config.authSecret, config.dataDir)
  const auth =
    overrides.auth ??
    buildAuth(config, secret, email, logger, {
      onAgentApproved: (userId, address) =>
        agents.approvedOnWebsite(userId, address),
      onSignedIn: (userId) =>
        activity.record(userId, { action: ActivityAction.SignedIn }),
    })
  const userDao = new PostgresUserDao(database)
  const users = new UserService({ users: userDao, auth })
  const realtime = new RealtimeHub(REALTIME_LIMITS, logger)
  // Every other process tells the web server what it changed and queued, through its socket.
  const channel = isWebServer
    ? undefined
    : new ChannelClient(channelSocketPath(config), logger)
  const { otherServers } = overrides
  const everyServer: ChangePublisher = {
    publish(userId, event) {
      realtime.publish(userId, event)
      otherServers?.publish(userId, event)
    },
  }
  const changes = overrides.changes ?? channel ?? new TabPublisher(everyServer)
  let workers: WorkerSupervisor | undefined

  const core = buildJobCore({
    config,
    database,
    clock,
    ids,
    logger,
    changes,
    imageEngine: overrides.imageEngine,
    aiEngine: overrides.aiEngine,
    maskEngine: overrides.maskEngine,
    segmentEngine: overrides.segmentEngine,
    inpaintEngine: overrides.inpaintEngine,
    denoiseEngine: overrides.denoiseEngine,
    faceRestoreEngine: overrides.faceRestoreEngine,
    colouriseEngine: overrides.colouriseEngine,
    deblurEngine: overrides.deblurEngine,
    lowLightEngine: overrides.lowLightEngine,
    searchEngine: overrides.searchEngine,
    captionEngine: overrides.captionEngine,
    textEngine: overrides.textEngine,
    slots: isWebServer
      ? NO_SLOTS
      : {
          [WorkerPool.Cpu]: config.cpuWorkers,
          [WorkerPool.Gpu]: config.gpuWorkers,
        },
    onQueued: (queued) => {
      const pools = poolsOf(queued)
      workers?.wake(pools)
      channel?.queued(pools)
    },
  })
  const {
    activity,
    daos,
    stores,
    results,
    previewCopies,
    usedItems,
    jobs,
    workflows,
    aiTools,
    sources,
    luts,
    lutExports,
    recipes,
    documents,
  } = core
  const inspector = new SharpImageInspector()
  const paintBucket = new PaintBucketService({
    documents: daos.documents,
    sources: daos.sources,
    sourceStore: stores.sources,
  })
  const masks = new MaskService({
    documents: daos.documents,
    sources: daos.sources,
    sourceStore: stores.sources,
  })
  const colourRange = new ColourRangeService({ placer: core.maskParts })
  const transparencyMasks = new TransparencyMaskService({
    placer: core.maskParts,
  })
  const onnxMasks = new OnnxMaskService({
    mattes: core.mattes,
    registry: aiTools,
    jobs,
  })
  const clickSelect = new ClickSelectService({
    mattes: core.mattes,
    registry: aiTools,
    jobs,
  })
  const objectRemoval = new ObjectRemovalService({
    fills: core.fills,
    registry: aiTools,
    jobs,
  })
  const layerPictures = new LayerPictureService(core.fills)
  const portraitFocus = new PortraitFocusService({
    depths: core.portraitDepths,
    documents,
    registry: aiTools,
    jobs,
  })
  const onnxModels = new OnnxModelService({
    modelsRoot: path.resolve(ONNX_MODELS_ROOT),
  })
  const bundles = new DocumentBundleService({
    documents: daos.documents,
    documentService: documents,
    workflowService: workflows,
    usedItems,
    sources,
    results,
    luts,
    planner: core.planner,
    inspector,
    logger,
    workRoot: workDir(config),
    maxBundleBytes: config.maxBundleBytes,
  })
  const createFrom = new CreateFromService({
    documents,
    workflows,
    sources: daos.sources,
  })
  const chosenImages = new ChosenImagesService({
    sources: daos.sources,
    search: core.search,
    documents,
    workflows,
  })
  const keybindings = new KeybindingService({
    keybindings: new PostgresKeybindingDao(database),
    clock,
    changes,
  })
  const agents: AgentAccessService = new AgentAccessService({
    agents: new PostgresAgentAccessDao(database),
    users: userDao,
    directory: auth,
    resource: mcpAddress(config.baseUrl),
    clock,
    ids,
    changes,
    activity,
    logger,
  })
  const apiKeys = new ApiKeyService({
    keys: new PostgresApiKeyDao(database),
    users: userDao,
    clock,
    ids,
    changes,
    activity,
    logger,
  })
  const webhookDao = new PostgresWebhookDao(database)
  const webhookPost = overrides.webhookPost ?? new WebhookPoster()
  const webhookSecrets = new SecretBox(keyFor(WEBHOOK_KEY, secret))
  const webhooks = new WebhookService({
    webhooks: webhookDao,
    post: webhookPost,
    secrets: webhookSecrets,
    clock,
    ids,
    changes,
    activity,
  })
  const deliverer = new WebhookDeliverer({
    webhooks: webhookDao,
    post: webhookPost,
    secrets: webhookSecrets,
    clock,
    changes,
    logger,
  })
  const apiDocument = new ApiDocumentService(describeApi)
  const idempotency = new IdempotencyService({
    keys: new PostgresIdempotencyDao(database),
    clock,
  })
  const renders = new RenderService({
    documents: daos.documents,
    workflows: daos.workflows,
    planner: core.planner,
    jobs,
    jobDao: daos.jobs,
    results,
    renders: stores.renders,
    registry: aiTools,
    clock,
    activity,
  })
  const aiToolOffers = new AiToolService(aiTools)
  const running = core.scheduler
  if (isWebServer) {
    workers = new WorkerSupervisor({
      counts: {
        [WorkerPool.Cpu]: config.cpuWorkers,
        [WorkerPool.Gpu]: config.gpuWorkers,
      },
      startWorker: overrides.startWorker ?? forkWorker(config, { logger }),
      queue: daos.jobs,
      reapOrphans: () => running.reapOrphans(),
      logger,
    })
  }

  const maintenanceLock = new PostgresMaintenanceLockDao(database)

  /** The work folder is this server's own; the rest is shared, so one server at a time cleans it. */
  async function runMaintenance(): Promise<void> {
    await removeOlderThan(workDir(config), WORK_FOLDER_MAX_AGE_MS)
    await maintenanceLock.whileHeld(async () => {
      await sources.sweepOrphans(ORPHAN_GRACE_MS)
      await luts.sweepOrphans(ORPHAN_GRACE_MS)
      await results.sweepOrphans(ORPHAN_GRACE_MS)
      await stores.renders.removeOld()
      await jobs.sweepFinished(config.jobRetentionDays)
      await idempotency.sweep()
      await agents.sweep()
      await activity.sweep(config.activityRetentionDays)
      await webhooks.sweep(config.jobRetentionDays)
      await core.search.queueWaiting()
      await core.captions.queueWaiting()
      await core.texts.queueWaiting()
    })
  }

  let maintenanceTimer: ReturnType<typeof setInterval> | undefined
  let runCloser: Repeating | undefined
  let cleaning: Promise<void> = Promise.resolve()

  function cleanUp(): void {
    cleaning = runMaintenance().catch((error: unknown) => {
      logger.error('Cleanup failed', {
        detail: error instanceof Error ? error.message : String(error),
      })
    })
  }
  let closing: Promise<void> | undefined

  return {
    config,
    database,
    auth,
    users,
    activity,
    apiKeys,
    agents,
    webhooks,
    apiDocument,
    sources,
    luts,
    lutExports,
    recipes,
    documents,
    paintBucket,
    masks,
    colourRange,
    transparencyMasks,
    onnxMasks,
    clickSelect,
    objectRemoval,
    portraitFocus,
    browserAiSteps: core.browserAiSteps,
    onnxModels,
    results,
    previewCopies,
    search: core.search,
    captions: core.captions,
    texts: core.texts,
    renders,
    bundles,
    jobs,
    workflows,
    createFrom,
    chosenImages,
    keybindings,
    idempotency,
    handlers: {
      activity: new ActivityHandler(activity),
      browserAiSteps: new BrowserAiStepHandler(core.browserAiSteps),
      clickSelect: new ClickSelectHandler(clickSelect),
      colourRange: new ColourRangeHandler(colourRange),
      layerPictures: new LayerPictureHandler(layerPictures),
      masks: new MaskHandler(masks),
      objectRemoval: new ObjectRemovalHandler(objectRemoval),
      onnxMasks: new OnnxMaskHandler(onnxMasks),
      paintBucket: new PaintBucketHandler(paintBucket),
      portraitFocus: new PortraitFocusHandler(portraitFocus),
      previewCopies: new PreviewCopyHandler(previewCopies),
      results: new ResultHandler(results),
      transparencyMasks: new TransparencyMaskHandler(transparencyMasks),
      aiTools: new AiToolHandler(aiToolOffers),
      apiDocument: new ApiDocumentHandler(apiDocument),
      agents: new AgentAccessHandler(agents),
      apiKeys: new ApiKeyHandler(apiKeys),
      auth: new AuthHandler(new AuthService({ emailEnabled: email !== null })),
      bundles: new DocumentBundleHandler(bundles),
      captions: new CaptionHandler(core.captions),
      chosenImages: new ChosenImagesHandler(chosenImages),
      createFrom: new CreateFromHandler(createFrom),
      credits: new CreditHandler(new CreditService()),
      documents: new DocumentHandler(documents),
      jobs: new JobHandler(jobs),
      keybindings: new KeybindingHandler(keybindings),
      lutExports: new LutExportHandler(lutExports),
      recipes: new RecipeHandler(recipes),
      luts: new LutHandler(luts),
      onnxModels: new OnnxModelHandler(onnxModels),
      realtime: new RealtimeHandler(new RealtimeService(config.realtime.url)),
      renders: new RenderHandler(renders),
      search: new SearchHandler(core.search),
      sources: new SourceHandler(sources),
      texts: new TextReadingHandler(core.texts),
      users: new UserHandler(users),
      webhooks: new WebhookHandler(webhooks),
      workflows: new WorkflowHandler(workflows),
    },
    agentHandlers: agentHandlers(
      agentServices(
        {
          activity,
          createFrom,
          documents,
          jobs,
          luts,
          portraitFocus,
          previewCopies,
          renders,
          results,
          sources,
          workflows,
          aiTools: aiToolOffers,
          masks: onnxMasks,
          search: core.search,
        },
        ids,
      ),
    ),
    questionKey: keyFor(QUESTION_KEY, secret),
    aiTools: aiToolOffers,
    jobStatistics: new PostgresJobStatisticsDao(database),
    alertStates: new PostgresAlertStateDao(database),
    email,
    realtime,
    changes,
    workers,
    scheduler: running,
    runMaintenance,
    async startBackground() {
      if (workers === undefined) await running.start()
      else await workers.start()
      deliverer.start()
      runCloser = repeat({
        name: 'Ending runs left unended',
        everyMs: CLOSE_RUNS_EVERY_MS,
        logger,
        work: () => workflows.closeEndedRuns(),
      })
      cleanUp()
      maintenanceTimer = setInterval(cleanUp, MILLISECONDS_PER_DAY)
      maintenanceTimer.unref()
    },
    close() {
      closing ??= (async () => {
        if (maintenanceTimer !== undefined) clearInterval(maintenanceTimer)
        await workers?.stop()
        await runCloser?.stop()
        await cleaning
        await running.stop({ abort: true })
        await deliverer.stop()
        await aiTools.close()
        await core.searchEngine.close()
        await core.captionEngine.close()
        await core.textEngine.close()
        await channel?.close()
        await auth.close()
        stores.close()
        await database.destroy()
      })()
      return closing
    },
  }
}
