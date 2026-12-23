import { tmpdir } from 'node:os'
import path from 'node:path'

import { apiContract } from '@/features/api/contract'

import { AiToolRegistry } from '../ai/ai-tool-registry.ts'
import { createApi } from '../api/api.ts'
import { MemoryDocumentDao } from '../dao/memory/document-dao.ts'
import { MemoryIdempotencyDao } from '../dao/memory/idempotency-dao.ts'
import { MemoryJobDao } from '../dao/memory/job-dao.ts'
import { MemoryKeybindingDao } from '../dao/memory/keybinding-dao.ts'
import { MemoryLutDao } from '../dao/memory/lut-dao.ts'
import { MemorySourceDao } from '../dao/memory/source-dao.ts'
import { MemoryStore } from '../dao/memory/store.ts'
import { MemoryWorkflowDao } from '../dao/memory/workflow-dao.ts'
import type { Actor } from '../domain/actor.ts'
import { systemClock, uuidGenerator } from '../domain/clock.ts'
import { CreateFromHandler } from '../handlers/create-from-handler.ts'
import { DocumentBundleHandler } from '../handlers/document-bundle-handler.ts'
import { DocumentHandler } from '../handlers/document-handler.ts'
import { JobHandler } from '../handlers/job-handler.ts'
import { KeybindingHandler } from '../handlers/keybinding-handler.ts'
import { RenderHandler } from '../handlers/render-handler.ts'
import { WorkflowHandler } from '../handlers/workflow-handler.ts'
import { MemoryLogger } from '../http/logger.ts'
import { MemoryRateLimiter } from '../limits/memory-rate-limiter.ts'
import { CreateFromService } from '../services/create-from-service.ts'
import { DocumentService } from '../services/document-service.ts'
import { IdempotencyService } from '../services/idempotency-service.ts'
import { JobService } from '../services/job-service.ts'
import { KeybindingService } from '../services/keybinding-service.ts'
import { UsedItems } from '../services/used-items.ts'
import { WorkflowService } from '../services/workflow-service.ts'
import { DescribedApi } from './described-api.ts'
import { RecordingPublisher } from './fakes.ts'
import { unused } from './unused.ts'

export const API_URL = 'http://localhost/api/v1'
const ADDRESS = '127.0.0.1'
const NO_LIMIT = Number.MAX_SAFE_INTEGER

/** What a test can stand in for; the services that need files or the database in one piece are not made here. */
export type ApiStandIns = {
  bundles?: ConstructorParameters<typeof DocumentBundleHandler>[0]
  renders?: ConstructorParameters<typeof RenderHandler>[0]
  strokeByteLimit?: number
  waitingJobLimit?: number
}

/** The whole API over data held in memory, each answer checked against its OpenAPI document. */
export class ApiHarness {
  /** Who is asking; null for someone who is not signed in. */
  actor: Actor | null = { userId: 'ann', name: 'Ann' }
  readonly logger = new MemoryLogger()
  readonly changes = new RecordingPublisher()
  readonly store = new MemoryStore()
  readonly keybindings = new MemoryKeybindingDao()
  readonly sources = new MemorySourceDao(this.store)
  api: DescribedApi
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
    bundles = unused('bundles'),
    renders = unused('renders'),
    strokeByteLimit = NO_LIMIT,
    waitingJobLimit = NO_LIMIT,
  }: ApiStandIns): Parameters<typeof createApi>[0] {
    const { changes, sources, store } = this
    const documentDao = new MemoryDocumentDao(store)
    const workflowDao = new MemoryWorkflowDao(store)
    const luts = new MemoryLutDao(store)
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
    const workflows = new WorkflowService({
      ...shared,
      workflows: workflowDao,
      jobs,
      jobDao,
      registry: new AiToolRegistry([]),
      results: unused('results'),
      workRoot: path.join(tmpdir(), 'lemonify-api-tests'),
    })
    this.workflows = workflows
    this.jobs = jobs
    return {
      guard: {
        auth: { getActor: async () => this.actor },
        logger: this.logger,
        rateLimiter: new MemoryRateLimiter(() => 0),
      },
      idempotency: new IdempotencyService({
        keys: new MemoryIdempotencyDao(),
        clock: systemClock,
      }),
      handlers: {
        bundles: new DocumentBundleHandler(bundles),
        createFrom: new CreateFromHandler(
          new CreateFromService({ documents, workflows, sources }),
        ),
        documents: new DocumentHandler(documents),
        jobs: new JobHandler(jobs),
        keybindings: new KeybindingHandler(
          new KeybindingService({
            keybindings: this.keybindings,
            clock: systemClock,
            changes,
          }),
        ),
        renders: new RenderHandler(renders),
        workflows: new WorkflowHandler(workflows),
      },
    }
  }

  handle = (request: Request): Promise<Response> =>
    this.api.handle(request, ADDRESS)

  /** Sends a request; `body` goes as JSON unless it is text already. */
  send(method: string, address: string, body?: unknown): Promise<Response> {
    return this.handle(
      new Request(API_URL + address, {
        method,
        ...(body === undefined
          ? {}
          : {
              headers: { 'Content-Type': 'application/json' },
              body: typeof body === 'string' ? body : JSON.stringify(body),
            }),
      }),
    )
  }

  /** Adds an image of the person asking to the library. */
  async addImage(id: string, fileName = 'cat.png'): Promise<void> {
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
    })
  }
}
