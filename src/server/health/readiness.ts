import type { Logger } from '../http/logger.ts'

export enum HealthState {
  Ok = 'ok',
  Unavailable = 'unavailable',
}

/** What the website needs beside itself; each says whether it can be used now. */
export type HealthChecks = Record<
  'database' | 'valkey' | 'workers',
  () => Promise<boolean>
>

type CheckName = 'website' | keyof HealthChecks

export type Health = {
  status: HealthState
  checks: Partial<Record<CheckName, HealthState>>
}

export type ReadinessTiming = {
  /** How long a part may take to answer. */
  timeoutMs: number
  /** How long an answer is given again, so a flood of questions never reaches the database. */
  keptMs: number
}

const DEFAULT_TIMING: ReadinessTiming = { timeoutMs: 2000, keptMs: 2000 }

export type ReadinessOptions = {
  /** Starts the website if it is not up yet, and gives what to check. */
  start(): Promise<HealthChecks>
  logger: Logger
  timing?: ReadinessTiming
}

function stateOf(isUsable: boolean): HealthState {
  return isUsable ? HealthState.Ok : HealthState.Unavailable
}

function detailOf(error: unknown): string {
  return error instanceof Error ? error.message : String(error)
}

/** What `work` gives, or undefined when it takes longer than `ms`. */
async function within<T>(work: Promise<T>, ms: number): Promise<T | undefined> {
  let timer: ReturnType<typeof setTimeout> | undefined
  const late = new Promise<undefined>((resolve) => {
    timer = setTimeout(() => resolve(undefined), ms)
  })
  try {
    return await Promise.race([work, late])
  } finally {
    clearTimeout(timer)
  }
}

/**
 * Whether this web server can do its work: it has started, and the database,
 * Valkey and its workers can be used. Anyone may ask, so the answer says which
 * part is missing and never why; the log has the reason.
 */
export class Readiness {
  readonly #options: ReadinessOptions
  readonly #timing: ReadinessTiming
  readonly #pending = new Map<keyof HealthChecks, Promise<boolean>>()
  #latest: { health: Promise<Health>; until: number } | undefined

  constructor(options: ReadinessOptions) {
    this.#options = options
    this.#timing = options.timing ?? DEFAULT_TIMING
  }

  read(): Promise<Health> {
    if (this.#latest !== undefined && Date.now() < this.#latest.until) {
      return this.#latest.health
    }
    const latest = { health: this.#check(), until: Number.POSITIVE_INFINITY }
    this.#latest = latest
    return latest.health.finally(() => {
      latest.until = Date.now() + this.#timing.keptMs
    })
  }

  async #check(): Promise<Health> {
    const checks = await this.#started()
    if (checks === undefined) {
      return {
        status: HealthState.Unavailable,
        checks: { website: HealthState.Unavailable },
      }
    }
    const [database, valkey, workers] = await Promise.all([
      this.#ask('database', checks),
      this.#ask('valkey', checks),
      this.#ask('workers', checks),
    ])
    return {
      status: stateOf(database && valkey && workers),
      checks: {
        website: HealthState.Ok,
        database: stateOf(database),
        valkey: stateOf(valkey),
        workers: stateOf(workers),
      },
    }
  }

  /** Why it could not start is in the log already. */
  #started(): Promise<HealthChecks | undefined> {
    const starting = this.#options.start().catch(() => undefined)
    return within(starting, this.#timing.timeoutMs)
  }

  async #ask(name: keyof HealthChecks, checks: HealthChecks): Promise<boolean> {
    const asked = this.#pending.get(name) ?? this.#run(name, checks[name])
    return (await within(asked, this.#timing.timeoutMs)) ?? false
  }

  /** One that hangs is asked once, not again by everyone who wants to know. */
  #run(
    name: keyof HealthChecks,
    check: () => Promise<boolean>,
  ): Promise<boolean> {
    const running = check()
      .catch((error: unknown) => {
        this.#options.logger.warn('A health check failed', {
          check: name,
          detail: detailOf(error),
        })
        return false
      })
      .finally(() => this.#pending.delete(name))
    this.#pending.set(name, running)
    return running
  }
}
