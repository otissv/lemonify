import type { AlertStateDao } from '../dao/alert-state-dao.ts'
import { isoNow } from '../domain/clock.ts'
import type { Clock } from '../domain/clock.ts'
import { alertEmail } from '../email/alert-email.ts'
import type { AlertNews } from '../email/alert-email.ts'
import type { EmailSender } from '../email/email-sender.ts'
import type { Logger } from '../http/logger.ts'
import type { Alert } from './alert-rules.ts'

/** How many checks in a row must find nothing before an alert is over, so one that comes and goes is one alert. */
const CALM_CHECKS = 3
/** While email cannot be sent, no more than this is kept to send; all of it is in the log. */
const MOST_UNSENT = 100

type AlertMonitorDependencies = {
  /** Where the alerts come from, for the person who reads them. */
  source: string
  find(): Promise<Alert[]>
  states: AlertStateDao
  /** Null when alerts are only in the log. */
  email: { sender: EmailSender; to: string } | null
  logger: Logger
  clock: Clock
}

/** Tells the people who run the website when something passes its limit, and when that is over. */
export class AlertMonitor {
  readonly #deps: AlertMonitorDependencies
  readonly #calmChecks = new Map<string, number>()
  #unsent: AlertNews[] = []

  constructor(deps: AlertMonitorDependencies) {
    this.#deps = deps
  }

  async check(): Promise<void> {
    const found = await this.#deps.find()
    await this.#begin(found)
    await this.#endOthers(new Set(found.map(({ key }) => key)))
    await this.#send()
  }

  async #begin(found: ReadonlyArray<Alert>): Promise<void> {
    const { states, clock, logger, source } = this.#deps
    for (const { key, text } of found) {
      this.#calmChecks.delete(key)
      const isNew = await states.begin({ key, text, startedAt: isoNow(clock) })
      if (!isNew) continue
      logger.error('Alert', { source, key, detail: text })
      this.#tell({ isOver: false, text })
    }
  }

  async #endOthers(found: ReadonlySet<string>): Promise<void> {
    const { states, logger, source } = this.#deps
    for (const { key, text } of await states.list()) {
      if (found.has(key)) continue
      const calm = (this.#calmChecks.get(key) ?? 0) + 1
      this.#calmChecks.set(key, calm)
      if (calm < CALM_CHECKS) continue
      this.#calmChecks.delete(key)
      if (!(await states.end(key))) continue
      logger.info('Alert over', { source, key, detail: text })
      this.#tell({ isOver: true, text })
    }
  }

  #tell(news: AlertNews): void {
    if (this.#deps.email === null) return
    this.#unsent = [...this.#unsent, news].slice(-MOST_UNSENT)
  }

  async #send(): Promise<void> {
    const { email, logger, source } = this.#deps
    if (email === null || this.#unsent.length === 0) return
    const { sender, to } = email
    try {
      await sender.send({ to, ...alertEmail(source, this.#unsent) })
      this.#unsent = []
    } catch (error) {
      logger.error('An alert could not be emailed', {
        detail: error instanceof Error ? error.message : String(error),
      })
    }
  }
}
