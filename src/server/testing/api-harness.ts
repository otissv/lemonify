import { tmpdir } from 'node:os'
import path from 'node:path'

import { apiContract } from '@/features/api/contract'

import { AiToolRegistry } from '../ai/ai-tool-registry.ts'
import { createApi } from '../api/api.ts'
import { describeOwnApi } from '../api/own-api-document.ts'
import { MemoryActivityDao } from '../dao/memory/activity-dao.ts'
import { MemoryAgentAccessDao } from '../dao/memory/agent-access-dao.ts'
import { MemoryApiKeyDao } from '../dao/memory/api-key-dao.ts'
import { MemoryCaptionDao } from '../dao/memory/caption-dao.ts'
import { MemoryDocumentDao } from '../dao/memory/document-dao.ts'
import { MemoryIdempotencyDao } from '../dao/memory/idempotency-dao.ts'
import { MemoryJobDao } from '../dao/memory/job-dao.ts'
import { MemoryKeybindingDao } from '../dao/memory/keybinding-dao.ts'
import { MemoryLutDao } from '../dao/memory/lut-dao.ts'
import { MemoryRecipeDao } from '../dao/memory/recipe-dao.ts'
import { MemoryResultDao } from '../dao/memory/result-dao.ts'
import { MemorySearchDao } from '../dao/memory/search-dao.ts'
import { MemorySourceDao } from '../dao/memory/source-dao.ts'
import type { SourceRecord } from '../dao/source-dao.ts'
import { MemoryStore } from '../dao/memory/store.ts'
import { MemoryTextDao } from '../dao/memory/text-dao.ts'
import { MemoryWebhookDao } from '../dao/memory/webhook-dao.ts'
import { MemoryUserDao } from '../dao/memory/user-dao.ts'
import { MemoryWorkflowDao } from '../dao/memory/workflow-dao.ts'
import type { Actor } from '../domain/actor.ts'
import type { AgentToken } from '../domain/agent.ts'
import { systemClock, uuidGenerator } from '../domain/clock.ts'
import { ActivityHandler } from '../handlers/activity-handler.ts'
import { AgentAccessHandler } from '../handlers/agent-access-handler.ts'
import { agentHandlers } from '../handlers/agent-handlers.ts'
import { AiToolHandler } from '../handlers/ai-tool-handler.ts'
import { ApiDocumentHandler } from '../handlers/api-document-handler.ts'
import { ApiKeyHandler } from '../handlers/api-key-handler.ts'
import { AuthHandler } from '../handlers/auth-handler.ts'
import { CaptionHandler } from '../handlers/caption-handler.ts'
import { ChosenImagesHandler } from '../handlers/chosen-images-handler.ts'
import { CreateFromHandler } from '../handlers/create-from-handler.ts'
import { CreditHandler } from '../handlers/credit-handler.ts'
import { DocumentBundleHandler } from '../handlers/document-bundle-handler.ts'
import { DocumentHandler } from '../handlers/document-handler.ts'
import { JobHandler } from '../handlers/job-handler.ts'
import { KeybindingHandler } from '../handlers/keybinding-handler.ts'
import { LutExportHandler } from '../handlers/lut-export-handler.ts'
import { LutHandler } from '../handlers/lut-handler.ts'
import { OnnxModelHandler } from '../handlers/onnx-model-handler.ts'
import { RealtimeHandler } from '../handlers/realtime-handler.ts'
import { RecipeHandler } from '../handlers/recipe-handler.ts'
import { RenderHandler } from '../handlers/render-handler.ts'
import { SearchHandler } from '../handlers/search-handler.ts'
import { SourceHandler } from '../handlers/source-handler.ts'
import { TextReadingHandler } from '../handlers/text-reading-handler.ts'
import { UserHandler } from '../handlers/user-handler.ts'
import { WebhookHandler } from '../handlers/webhook-handler.ts'
import { WorkflowHandler } from '../handlers/workflow-handler.ts'
import { BrowserAiStepHandler } from '../handlers/browser-ai-step-handler.ts'
import { ClickSelectHandler } from '../handlers/click-select-handler.ts'
import { ColourRangeHandler } from '../handlers/colour-range-handler.ts'
import { LayerPictureHandler } from '../handlers/layer-picture-handler.ts'
import { MaskHandler } from '../handlers/mask-handler.ts'
import { ObjectRemovalHandler } from '../handlers/object-removal-handler.ts'
import { OnnxMaskHandler } from '../handlers/onnx-mask-handler.ts'
import { PaintBucketHandler } from '../handlers/paint-bucket-handler.ts'
import { PortraitFocusHandler } from '../handlers/portrait-focus-handler.ts'
import { PreviewCopyHandler } from '../handlers/preview-copy-handler.ts'
import { ResultHandler } from '../handlers/result-handler.ts'
import { TransparencyMaskHandler } from '../handlers/transparency-mask-handler.ts'
import { MemoryLogger } from '../http/logger.ts'
import { MemoryRateLimiter } from '../limits/memory-rate-limiter.ts'
import { RequestMetrics } from '../metrics/request-metrics.ts'
import { createMcpEndpoint } from '../mcp/mcp-endpoint.ts'
import type { McpEndpoint } from '../mcp/mcp-endpoint.ts'
import { ActivityService } from '../services/activity-service.ts'
import { AiToolService } from '../services/ai-tool-service.ts'
import type { AiToolList } from '../services/ai-tool-service.ts'
import { ApiDocumentService } from '../services/api-document-service.ts'
import { AgentAccessService } from '../services/agent-access-service.ts'
import { agentServices } from '../services/agent-services.ts'
import type { AgentServices } from '../services/agent-services.ts'
import { ApiKeyService } from '../services/api-key-service.ts'
import { AuthService } from '../services/auth-service.ts'
import { CaptionService } from '../services/caption-service.ts'
import { ChosenImagesService } from '../services/chosen-images-service.ts'
import { CreateFromService } from '../services/create-from-service.ts'
import { CreditService } from '../services/credit-service.ts'
import { DocumentService } from '../services/document-service.ts'
import { IdempotencyService } from '../services/idempotency-service.ts'
import { JobService } from '../services/job-service.ts'
import { KeybindingService } from '../services/keybinding-service.ts'
import { LutService } from '../services/lut-service.ts'
import type { PreviewCopyService } from '../services/preview-copy-service.ts'
import { RealtimeService } from '../services/realtime-service.ts'
import { RecipeService } from '../services/recipe-service.ts'
import { ResultService } from '../services/result-service.ts'
import { SearchService } from '../services/search-service.ts'
import { SourceService } from '../services/source-service.ts'
import { TextReadingService } from '../services/text-reading-service.ts'
import { UsedItems } from '../services/used-items.ts'
import { UserService } from '../services/user-service.ts'
import { WebhookService } from '../services/webhook-service.ts'
import { SecretBox } from '../webhooks/webhook-secret.ts'
import { WorkflowService } from '../services/workflow-service.ts'
import { STANDARD_CATALOGUE } from '../tools/standard-catalogue.ts'
import { DescribedApi } from './described-api.ts'
import {
  FakeImageInspector,
  FakeWebhookPost,
  MemoryResultStore,
  MemorySourceStore,
  RecordingPreviewCopies,
  RecordingPublisher,
} from './fakes.ts'
import { unused } from './unused.ts'

const SITE_URL = 'http://localhost:3000'
export const API_URL = 'http://localhost/api/v1'
const ADDRESS = '127.0.0.1'
export const DEFAULT_SCRIPT = 'latin'
const SCRIPTS = [
  { id: DEFAULT_SCRIPT, name: 'Latin', languages: 'English, French' },
  { id: 'greek', name: 'Greek', languages: 'Greek' },
]
export const REALTIME_URL = 'ws://localhost:4001'
export const SEARCH_MODEL = 'search'
/** Nothing works a search text out here, so a search by meaning soon gives up. */
const SEARCH_WAIT_MS = 20
/** Nothing runs the jobs here, so an agent soon hears that they wait. */
const AGENT_WAITS = { lookMs: 20, workMs: 20, runCheckMs: 5 }
const QUESTION_KEY = new Uint8Array(32).fill(7)
const NO_LIMIT = Number.MAX_SAFE_INTEGER

/** What a test can stand in for; the services that need files or the database in one piece are not made here. */
export type ApiStandIns = {
  aiTools?: AiToolList
  bundles?: ConstructorParameters<typeof DocumentBundleHandler>[0]
  lutExports?: ConstructorParameters<typeof LutExportHandler>[0]
  onnxModels?: ConstructorParameters<typeof OnnxModelHandler>[0]
  renders?: Partial<ConstructorParameters<typeof RenderHandler>[0]>
  browserAiSteps?: Partial<
    ConstructorParameters<typeof BrowserAiStepHandler>[0]
  >
  clickSelect?: Partial<ConstructorParameters<typeof ClickSelectHandler>[0]>
  colourRange?: Partial<ConstructorParameters<typeof ColourRangeHandler>[0]>
  layerPictures?: Partial<ConstructorParameters<typeof LayerPictureHandler>[0]>
  masks?: Partial<ConstructorParameters<typeof MaskHandler>[0]>
  objectRemoval?: Partial<ConstructorParameters<typeof ObjectRemovalHandler>[0]>
  onnxMasks?: Partial<ConstructorParameters<typeof OnnxMaskHandler>[0]>
  paintBucket?: Partial<ConstructorParameters<typeof PaintBucketHandler>[0]>
  portraitFocus?: Partial<ConstructorParameters<typeof PortraitFocusHandler>[0]>
  previewCopies?: Partial<ConstructorParameters<typeof PreviewCopyHandler>[0]>
  overviews?: Partial<
    Pick<PreviewCopyService, 'sourceOverview' | 'resultOverview'>
  >
  transparencyMasks?: Partial<
    ConstructorParameters<typeof TransparencyMaskHandler>[0]
  >
  resultByteLimit?: number
  strokeByteLimit?: number
  uploadByteLimit?: number
  waitingJobLimit?: number
}

/** The whole API over data held in memory, each answer checked against its OpenAPI document. */
export class ApiHarness {
  /** Who is asking; null for someone who is not signed in. */
  actor: Actor | null = { userId: 'ann', name: 'Ann' }
  /** What the token of the agent asking says; null for one with no good token. */
  agent: AgentToken | null = null
  readonly rateLimiter = new MemoryRateLimiter(() => 0)
  readonly logger = new MemoryLogger()
  readonly metrics = new RequestMetrics()
  readonly changes = new RecordingPublisher()
  readonly store = new MemoryStore()
  readonly keybindings = new MemoryKeybindingDao()
  readonly sources = new MemorySourceDao(this.store)
  readonly imageFiles = new MemorySourceStore()
  readonly luts = new MemoryLutDao(this.store)
  readonly lutFiles = new MemorySourceStore()
  /** What search by meaning compares, under `SEARCH_MODEL`. */
  readonly numbers = new MemorySearchDao(this.store)
  readonly captions = new MemoryCaptionDao(this.store)
  readonly texts = new MemoryTextDao(this.store)
  readonly results = new MemoryResultDao()
  readonly resultFiles = new MemoryResultStore()
  readonly users = new MemoryUserDao()
  readonly activity = new ActivityService({
    activity: new MemoryActivityDao(),
    clock: systemClock,
    ids: uuidGenerator,
    changes: this.changes,
    logger: this.logger,
  })
  readonly webhookDao = new MemoryWebhookDao()
  /** The apps that webhooks are sent to. */
  readonly webhookPost = new FakeWebhookPost()
  readonly webhooks = new WebhookService({
    webhooks: this.webhookDao,
    post: this.webhookPost,
    secrets: new SecretBox(new Uint8Array(32)),
    clock: systemClock,
    ids: uuidGenerator,
    changes: this.changes,
    activity: this.activity,
  })
  readonly agentDao = new MemoryAgentAccessDao()
  /** Every address is an agent's here, which calls itself Helper. */
  readonly agents = new AgentAccessService({
    agents: this.agentDao,
    users: this.users,
    directory: {
      findAgent: async (address) => {
        this.agentDao.addAgent(address, 'Helper')
        return { name: 'Helper' }
      },
    },
    resource: `${SITE_URL}/mcp`,
    clock: systemClock,
    ids: uuidGenerator,
    changes: this.changes,
    activity: this.activity,
    logger: this.logger,
  })
  readonly apiKeys = new ApiKeyService({
    keys: new MemoryApiKeyDao(),
    users: this.users,
    clock: systemClock,
    ids: uuidGenerator,
    changes: this.changes,
    activity: this.activity,
    logger: this.logger,
  })
  api: DescribedApi
  /** What agents use, over the same data. */
  mcp: McpEndpoint = unused('mcp')
  /** The services behind those tools. */
  forAgents: AgentServices = unused('forAgents')
  workflows: WorkflowService = unused('workflows')
  jobs: JobService = unused('jobs')

  private constructor(api: DescribedApi) {
    this.api = api
  }

  /** `answered` collects what the tests of a file had each endpoint answer. */
  static async start(
    answered: Set<string>,
    standIns: ApiStandIns = {},
  ): Promise<ApiHarness> {
    const harness = new ApiHarness(unused('api'))
    harness.api = await DescribedApi.of(
      apiContract,
      createApi(harness.#dependencies(standIns)),
      answered,
    )
    return harness
  }

  #dependencies({
    aiTools = unused('aiTools'),
    bundles = unused('bundles'),
    lutExports = unused('lutExports'),
    onnxModels = unused('onnxModels'),
    renders = {},
    browserAiSteps = {},
    clickSelect = {},
    colourRange = {},
    layerPictures = {},
    masks = {},
    objectRemoval = {},
    onnxMasks = {},
    paintBucket = {},
    portraitFocus = {},
    previewCopies = {},
    overviews = {},
    transparencyMasks = {},
    resultByteLimit = NO_LIMIT,
    strokeByteLimit = NO_LIMIT,
    uploadByteLimit = NO_LIMIT,
    waitingJobLimit = NO_LIMIT,
  }: ApiStandIns): Parameters<typeof createApi>[0] {
    const { changes, luts, sources, store } = this
    const documentDao = new MemoryDocumentDao(store)
    const workflowDao = new MemoryWorkflowDao(store)
    const usedItems = new UsedItems({
      documents: documentDao,
      workflows: workflowDao,
    })
    const shared = {
      luts,
      sources,
      changes,
      usedItems,
      clock: systemClock,
      ids: uuidGenerator,
    }
    const documents = new DocumentService({
      ...shared,
      documents: documentDao,
      cleanup: { onDocumentDeleted: async () => undefined },
      strokeByteLimit,
      depthByteLimit: NO_LIMIT,
    })
    const jobDao = new MemoryJobDao()
    const jobs = new JobService({
      jobs: jobDao,
      clock: systemClock,
      ids: uuidGenerator,
      maxWaitingPerUser: waitingJobLimit,
      onQueued: () => undefined,
    })
    const results = new ResultService({
      results: this.results,
      store: this.resultFiles,
      clock: systemClock,
      ids: uuidGenerator,
      maxBytesPerUser: resultByteLimit,
      changes,
      previewCopies: new RecordingPreviewCopies(),
    })
    const workflows = new WorkflowService({
      ...shared,
      workflows: workflowDao,
      jobs,
      jobDao,
      registry: new AiToolRegistry([]),
      results,
      workRoot: path.join(tmpdir(), 'lemonify-api-tests'),
    })
    this.workflows = workflows
    this.jobs = jobs
    const background = {
      sources,
      jobs,
      jobDao,
      changes,
      clock: systemClock,
      logger: this.logger,
    }
    const search = new SearchService({
      ...background,
      search: this.numbers,
      model: SEARCH_MODEL,
      waitMs: SEARCH_WAIT_MS,
    })
    const images = new SourceService({
      sources,
      documents: documentDao,
      workflows: workflowDao,
      search,
      store: this.imageFiles,
      inspector: new FakeImageInspector(),
      clock: systemClock,
      ids: uuidGenerator,
      maxUploadBytes: uploadByteLimit,
      changes,
      activity: this.activity,
      previewCopies: new RecordingPreviewCopies(),
      newPictures: [],
    })
    const createFrom = new CreateFromService({ documents, workflows, sources })
    const aiToolOffers = new AiToolService(aiTools)
    const lutService = new LutService({
      luts,
      documents: documentDao,
      workflows: workflowDao,
      store: this.lutFiles,
      clock: systemClock,
      ids: uuidGenerator,
      maxUploadBytes: uploadByteLimit,
      changes,
      activity: this.activity,
      catalogue: STANDARD_CATALOGUE,
    })
    this.forAgents = agentServices(
      {
        activity: this.activity,
        createFrom,
        documents,
        jobs,
        results,
        search,
        workflows,
        aiTools: aiToolOffers,
        luts: lutService,
        masks: unused('onnxMasks', onnxMasks),
        portraitFocus: unused('portraitFocus', portraitFocus),
        previewCopies: unused('overviews', overviews),
        renders: unused('renders', renders),
        sources: images,
      },
      uuidGenerator,
      AGENT_WAITS,
    )
    this.mcp = createMcpEndpoint({
      auth: {
        withAgent: async (_request, run) =>
          (this.agent === null ? null : await run(this.agent)) ??
          new Response(null, { status: 401 }),
      },
      agents: this.agents,
      handlers: agentHandlers(this.forAgents),
      rateLimiter: this.rateLimiter,
      logger: this.logger,
      metrics: this.metrics,
      siteUrl: SITE_URL,
      questionKey: QUESTION_KEY,
    })
    return {
      guard: {
        auth: { getActor: async () => this.actor },
        keys: this.apiKeys,
        logger: this.logger,
        metrics: this.metrics,
        rateLimiter: this.rateLimiter,
      },
      idempotency: new IdempotencyService({
        keys: new MemoryIdempotencyDao(),
        clock: systemClock,
      }),
      handlers: {
        activity: new ActivityHandler(this.activity),
        agents: new AgentAccessHandler(this.agents),
        aiTools: new AiToolHandler(aiToolOffers),
        apiDocument: new ApiDocumentHandler(
          new ApiDocumentService(describeOwnApi),
        ),
        apiKeys: new ApiKeyHandler(this.apiKeys),
        auth: new AuthHandler(new AuthService({ emailEnabled: true })),
        bundles: new DocumentBundleHandler(bundles),
        captions: new CaptionHandler(
          new CaptionService({
            ...background,
            captions: this.captions,
            model: 'captions',
          }),
        ),
        chosenImages: new ChosenImagesHandler(
          new ChosenImagesService({ sources, search, documents, workflows }),
        ),
        createFrom: new CreateFromHandler(createFrom),
        credits: new CreditHandler(new CreditService()),
        documents: new DocumentHandler(documents),
        jobs: new JobHandler(jobs),
        keybindings: new KeybindingHandler(
          new KeybindingService({
            keybindings: this.keybindings,
            clock: systemClock,
            changes,
          }),
        ),
        lutExports: new LutExportHandler(lutExports),
        luts: new LutHandler(lutService),
        onnxModels: new OnnxModelHandler(onnxModels),
        realtime: new RealtimeHandler(new RealtimeService(REALTIME_URL)),
        recipes: new RecipeHandler(
          new RecipeService({
            recipes: new MemoryRecipeDao(store),
            luts,
            clock: systemClock,
            changes,
          }),
        ),
        renders: new RenderHandler(unused('renders', renders)),
        results: new ResultHandler(results),
        browserAiSteps: new BrowserAiStepHandler(
          unused('browserAiSteps', browserAiSteps),
        ),
        clickSelect: new ClickSelectHandler(unused('clickSelect', clickSelect)),
        colourRange: new ColourRangeHandler(unused('colourRange', colourRange)),
        layerPictures: new LayerPictureHandler(
          unused('layerPictures', layerPictures),
        ),
        masks: new MaskHandler(unused('masks', masks)),
        objectRemoval: new ObjectRemovalHandler(
          unused('objectRemoval', objectRemoval),
        ),
        onnxMasks: new OnnxMaskHandler(unused('onnxMasks', onnxMasks)),
        paintBucket: new PaintBucketHandler(unused('paintBucket', paintBucket)),
        portraitFocus: new PortraitFocusHandler(
          unused('portraitFocus', portraitFocus),
        ),
        previewCopies: new PreviewCopyHandler(
          unused('previewCopies', previewCopies),
        ),
        transparencyMasks: new TransparencyMaskHandler(
          unused('transparencyMasks', transparencyMasks),
        ),
        search: new SearchHandler(search),
        sources: new SourceHandler(images),
        texts: new TextReadingHandler(
          new TextReadingService({
            ...background,
            texts: this.texts,
            scripts: SCRIPTS,
            defaultScript: DEFAULT_SCRIPT,
          }),
        ),
        users: new UserHandler(
          new UserService({ users: this.users, auth: unused('auth') }),
        ),
        webhooks: new WebhookHandler(this.webhooks),
        workflows: new WorkflowHandler(workflows),
      },
    }
  }

  handle = (request: Request): Promise<Response> =>
    this.api.handle(request, ADDRESS)

  /** Sends a request; `body` goes as JSON unless it is text already, and `headers` beside what the body needs. */
  send(
    method: string,
    address: string,
    body?: unknown,
    headers: Record<string, string> = {},
  ): Promise<Response> {
    return this.handle(
      new Request(API_URL + address, {
        method,
        headers:
          body === undefined
            ? headers
            : { 'Content-Type': 'application/json', ...headers },
        ...(body === undefined
          ? {}
          : { body: typeof body === 'string' ? body : JSON.stringify(body) }),
      }),
    )
  }

  /** Adds an image of the person asking to the library. */
  async addImage(
    id: string,
    fileName = 'cat.png',
    own: Partial<SourceRecord> = {},
  ): Promise<void> {
    await this.sources.insert({
      id,
      ownerId: this.actor?.userId ?? '',
      contentHash: `hash-${id}`,
      fileName,
      mediaType: 'image/png',
      bytes: 10,
      width: 4,
      height: 3,
      createdAt: '2026-01-01T00:00:00.000Z',
      ...own,
    })
  }
}
