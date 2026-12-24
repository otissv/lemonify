import '@tanstack/react-start/server-only'

import { hostname } from 'node:os'

import { createApi } from '../api/api.ts'
import type { Api } from '../api/api.ts'
import { startChannelServer } from '../channel/channel-server.ts'
import type { ChannelServer } from '../channel/channel-server.ts'
import { AppRole, createApp } from '../composition.ts'
import type { App } from '../composition.ts'
import { channelSocketPath, loadConfig } from '../config/config.ts'
import { readEnvironment } from '../config/environment.ts'
import { createMcpEndpoint } from '../mcp/mcp-endpoint.ts'
import type { McpEndpoint } from '../mcp/mcp-endpoint.ts'
import type { HealthChecks } from '../health/readiness.ts'
import { MetricsReport } from '../metrics/metrics-report.ts'
import { watchAlerts } from '../metrics/watch-alerts.ts'
import { systemClock } from '../domain/clock.ts'
import { RequestMetrics } from '../metrics/request-metrics.ts'
import type { HttpRuntime } from './guard.ts'
import { consoleLogger } from './logger.ts'
import { CloseCode } from '@/features/realtime/realtime-events'
import { ValkeyConnectionCounts } from '../realtime/connection-counts.ts'
import type { ConnectionCounts } from '../realtime/connection-counts.ts'
import { OtherServers } from '../realtime/other-servers.ts'
import {
  DEFAULT_REALTIME_TIMING,
  startRealtimeServer,
} from '../realtime/realtime-server.ts'
import type { RealtimeServer } from '../realtime/realtime-server.ts'
import type { RateLimiter } from '../limits/rate-limiter.ts'
import { rateLimitRules } from '../limits/rate-limits.ts'
import { ValkeyRateLimiter } from '../limits/valkey-rate-limiter.ts'
import { loadValkeyConfig } from '../valkey/valkey-config.ts'
import { Valkey } from '../valkey/valkey.ts'

const KEY = Symbol.for('lemonify.web-runtime')

export type WebRuntime = HttpRuntime & {
  metrics: RequestMetrics
  app: App
  /** What the website needs beside itself, and whether each can be used now. */
  health: HealthChecks
  /** What a monitoring program reads. */
  report: MetricsReport
  /** The API at `/api/v1`. */
  api: Api
  /** What agents use, at `/mcp`. */
  mcp: McpEndpoint
  /** Tells open tabs about changes. */
  realtime: RealtimeServer
  /** Hears the changes made by the other processes, for the open tabs. */
  channel: ChannelServer
}

type Holder = { [KEY]?: Promise<WebRuntime> }

/** How many tabs a person may have open, on every web server together. */
const MAX_CONNECTIONS_PER_USER = 20
/** Longer than two heartbeats, each of which says a connection is still open. */
const CONNECTION_LASTS_MS = 2.5 * DEFAULT_REALTIME_TIMING.heartbeatMs
const MISSED_CHANGES = 'Some updates may have been missed.'

async function listen(
  app: App,
  rateLimiter: RateLimiter,
  counts: ConnectionCounts,
): Promise<RealtimeServer> {
  const { host, port } = app.config.realtime
  try {
    return await startRealtimeServer({
      hub: app.realtime,
      auth: app.auth,
      logger: consoleLogger,
      limiter: rateLimiter,
      counts,
      trustedOrigins: app.config.trustedOrigins,
      host,
      port,
    })
  } catch (error) {
    const detail = messageOf(error)
    throw new Error(
      `The realtime server could not listen on ${host}:${port}. Free the port or set LEMONIFY_REALTIME_PORT. ${detail}`,
      { cause: error },
    )
  }
}

function healthOf(app: App, valkey: Valkey): HealthChecks {
  return {
    database: async () => {
      await app.database.raw('SELECT 1')
      return true
    },
    valkey: () => valkey.isReachable(),
    workers: async () => app.workers?.isWorking() ?? false,
  }
}

type Close = () => void | Promise<void>

/** Starts everything a request needs, adding how to close each part to `opened`. */
async function build(opened: Close[]): Promise<WebRuntime> {
  const environment = readEnvironment()
  const config = loadConfig(environment)
  const valkeyConfig = loadValkeyConfig(environment)
  const valkey = await Valkey.connect(valkeyConfig, consoleLogger)
  opened.push(() => valkey.close())
  const otherServers = new OtherServers(valkey, consoleLogger)
  const app = await createApp(config, { role: AppRole.WebServer, otherServers })
  opened.push(() => app.close())
  await otherServers.listen({
    onChange: (userId, event) => app.realtime.publish(userId, event),
    // A tab that connects again reads everything it shows once more.
    onMissed: () =>
      app.realtime.closeAll(CloseCode.TryAgainLater, MISSED_CHANGES),
  })
  await app.startBackground()
  const rateLimiter = new ValkeyRateLimiter(
    valkey,
    rateLimitRules(app.config.rateLimitMultiplier),
  )
  const { alerts, metricsToken } = app.config
  const metrics = new RequestMetrics({ slowMs: alerts.slowMs })
  const alarms = watchAlerts({
    server: hostname(),
    requests: metrics,
    jobs: app.jobStatistics,
    states: app.alertStates,
    limits: alerts,
    email: app.email,
    logger: consoleLogger,
    clock: systemClock,
  })
  opened.push(() => alarms.stop())
  const guard = {
    auth: app.auth,
    keys: app.apiKeys,
    logger: consoleLogger,
    metrics,
    rateLimiter,
  }
  const realtime = await listen(
    app,
    rateLimiter,
    new ValkeyConnectionCounts(valkey, {
      perUser: MAX_CONNECTIONS_PER_USER,
      lastsMs: CONNECTION_LASTS_MS,
    }),
  )
  opened.push(() => realtime.close())
  const mcp = createMcpEndpoint({
    rateLimiter,
    auth: app.auth,
    agents: app.agents,
    handlers: app.agentHandlers,
    logger: consoleLogger,
    metrics,
    siteUrl: app.config.baseUrl,
    questionKey: app.questionKey,
  })
  opened.push(() => mcp.close())
  return {
    app,
    health: healthOf(app, valkey),
    report: new MetricsReport({
      requests: metrics,
      jobs: app.jobStatistics,
      token: metricsToken,
      openTabs: () => app.realtime.size,
      clock: systemClock,
      logger: consoleLogger,
    }),
    api: createApi({
      guard,
      idempotency: app.idempotency,
      handlers: app.handlers,
    }),
    ...guard,
    mcp,
    realtime,
    channel: await startChannelServer({
      socketPath: channelSocketPath(app.config),
      logger: consoleLogger,
      onChange: (userId, event) => app.changes.publish(userId, event),
      onQueued: (pools) => app.workers?.wake(pools),
    }),
  }
}

function messageOf(error: unknown): string {
  return error instanceof Error ? error.message : String(error)
}

async function closeAll(opened: ReadonlyArray<Close>): Promise<void> {
  for (const close of [...opened].reverse()) {
    try {
      await close()
    } catch (error) {
      consoleLogger.warn('A part of the website did not close', {
        detail: messageOf(error),
      })
    }
  }
}

/** Visitors are told nothing of why the website could not start, so the log says it. */
async function start(): Promise<WebRuntime> {
  const opened: Close[] = []
  try {
    return await build(opened)
  } catch (error) {
    consoleLogger.error('The website could not start', {
      detail: messageOf(error),
    })
    await closeAll(opened)
    throw error
  }
}

/**
 * The one composed app of this web server process. It is kept on
 * `globalThis` so a dev-server reload does not open a second database
 * handle, a second Valkey connection or a second worker pool. The pool starts
 * here: the web server runs no Job itself, and its worker processes take the
 * previews, thumbnails, exports and AI steps it queues. However this process
 * ends, its workers see `fork`'s channel close, finish the job they run and
 * exit. One that could not start is tried again by the next request, so the
 * website comes up once the database, Valkey or a setting is put right.
 */
export function getRuntime(): Promise<WebRuntime> {
  const holder = globalThis as Holder
  if (holder[KEY] !== undefined) return holder[KEY]
  const starting = start()
  holder[KEY] = starting
  starting.catch(() => {
    if (holder[KEY] === starting) delete holder[KEY]
  })
  return starting
}
