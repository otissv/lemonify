import type { AlertConfig } from '../config/config.ts'
import type { AlertStateDao } from '../dao/alert-state-dao.ts'
import type { JobStatisticsDao } from '../dao/job-statistics-dao.ts'
import { MemoryAlertStateDao } from '../dao/memory/alert-state-dao.ts'
import type { Clock } from '../domain/clock.ts'
import { repeat } from '../domain/repeating.ts'
import type { EmailSender } from '../email/email-sender.ts'
import type { Logger } from '../http/logger.ts'
import { AlertMonitor } from './alert-monitor.ts'
import type { Alert } from './alert-rules.ts'
import { queueAlerts, requestAlerts } from './alert-rules.ts'
import { RECENT_MS } from './metrics-report.ts'
import type { RequestMetrics } from './request-metrics.ts'

export const ALERT_CHECK_MS = 60_000
const EVERY_SERVER = 'the queue every server shares'

type WatchAlertsOptions = {
  /** This server's name, for the alerts about its own requests. */
  server: string
  requests: Pick<RequestMetrics, 'lately'>
  jobs: JobStatisticsDao
  /** Kept in the database, for the alerts any server can find. */
  states: AlertStateDao
  limits: AlertConfig
  email: EmailSender | null
  logger: Logger
  clock: Clock
}

async function alertsOfTheQueue({
  jobs,
  clock,
  limits,
}: WatchAlertsOptions): Promise<Alert[]> {
  const now = clock.now()
  const since = new Date(now.getTime() - RECENT_MS)
  const queued = await jobs.queued(now.toISOString())
  const ended = await jobs.endedSince(since.toISOString())
  return queueAlerts(queued, ended, limits)
}

/** Looks each minute whether a limit is passed: apart for the requests and the queue, so one is watched when the other cannot be. */
export function watchAlerts(options: WatchAlertsOptions): {
  stop(): Promise<void>
} {
  const { server, requests, states, limits, logger, clock } = options
  const email =
    options.email === null || limits.email === null
      ? null
      : { sender: options.email, to: limits.email }
  const ofRequests = new AlertMonitor({
    source: server,
    find: async () => requestAlerts(requests.lately(RECENT_MS), limits),
    states: new MemoryAlertStateDao(),
    email,
    logger,
    clock,
  })
  const ofTheQueue = new AlertMonitor({
    source: EVERY_SERVER,
    find: () => alertsOfTheQueue(options),
    states,
    email,
    logger,
    clock,
  })
  const everyMs = ALERT_CHECK_MS
  const watching = [
    repeat({
      name: 'Checking the requests for alerts',
      everyMs,
      logger,
      work: () => ofRequests.check(),
    }),
    repeat({
      name: 'Checking the queue for alerts',
      everyMs,
      logger,
      work: () => ofTheQueue.check(),
    }),
  ]
  return {
    async stop() {
      await Promise.all(watching.map((each) => each.stop()))
    },
  }
}
