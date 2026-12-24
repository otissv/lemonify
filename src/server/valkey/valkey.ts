import { Redis } from 'iovalkey'
import type { RedisOptions } from 'iovalkey'

import { UnavailableError } from '../errors.ts'
import type { Logger } from '../http/logger.ts'
import type { ValkeyConfig } from './valkey-config.ts'

const CONNECT_TIMEOUT_MS = 2000
/** A request waits for its limits, so an answer slower than this counts as none. */
const COMMAND_TIMEOUT_MS = 500
const SOCKET_TIMEOUT_MS = 2000
const RETRY_STEP_MS = 100
const MAX_RETRY_MS = 2000
const KEEP_ALIVE_MS = 10_000
const UNREACHABLE = 'Lemonify is busy right now. Try again in a moment.'

function connectionOptions(config: ValkeyConfig): RedisOptions {
  return {
    host: config.host,
    port: config.port,
    password: config.password,
    ...(config.tls ? { tls: {} } : {}),
    lazyConnect: true,
    enableOfflineQueue: false,
    autoResendUnfulfilledCommands: false,
    maxRetriesPerRequest: 0,
    connectTimeout: CONNECT_TIMEOUT_MS,
    keepAlive: KEEP_ALIVE_MS,
    retryStrategy: (times) => Math.min(times * RETRY_STEP_MS, MAX_RETRY_MS),
  }
}

function detailOf(error: unknown): string {
  return error instanceof Error ? error.message : String(error)
}

/**
 * The web server's connection to Valkey. Only commands Valkey shares with Redis
 * are used (decision 24, "Where are rate limits kept?"). While it cannot be
 * reached every call fails at once with `UnavailableError`, and the connection
 * is made again on its own.
 */
export class Valkey {
  readonly #client: Redis
  readonly #config: ValkeyConfig
  readonly #listeners: Redis[] = []
  readonly #logger: Logger
  #lost = false

  private constructor(config: ValkeyConfig, logger: Logger) {
    this.#config = config
    this.#logger = logger
    this.#client = new Redis({
      ...connectionOptions(config),
      commandTimeout: COMMAND_TIMEOUT_MS,
      socketTimeout: SOCKET_TIMEOUT_MS,
    })
    this.#client.on('error', (error) => this.#onLost(error))
    this.#client.on('ready', () => this.#onReady())
  }

  /** Starts even when Valkey is not there yet: what needs it is refused or let through until it is. */
  static async connect(config: ValkeyConfig, logger: Logger): Promise<Valkey> {
    const valkey = new Valkey(config, logger)
    try {
      await valkey.#client.connect()
    } catch (error) {
      valkey.#onLost(error)
    }
    return valkey
  }

  key(name: string): string {
    return `${this.#config.prefix}:${name}`
  }

  /** Whether it answers now. Why it does not is logged when the connection is lost. */
  async isReachable(): Promise<boolean> {
    try {
      return (await this.#client.ping()) === 'PONG'
    } catch {
      return false
    }
  }

  /** Runs a script that nothing else can run in the middle of. */
  async run(
    script: string,
    keys: ReadonlyArray<string>,
    values: ReadonlyArray<string | number>,
  ): Promise<unknown> {
    try {
      return await this.#client.eval(script, keys.length, ...keys, ...values)
    } catch (error) {
      if (this.#client.status === 'ready') {
        this.#logger.error('Valkey could not run a script', {
          detail: detailOf(error),
        })
      }
      throw new UnavailableError(UNREACHABLE, { cause: error })
    }
  }

  /** Sends a message to every server listening now. It never waits and never fails: one sent while Valkey is away is lost. */
  publish(channel: string, message: string): void {
    this.#client.publish(this.key(channel), message).catch(() => undefined)
  }

  /**
   * Hears every message on a channel, on a connection of its own. `onListening`
   * is called each time listening starts, so after the connection was lost too,
   * when messages may have been missed.
   */
  async listen(
    channel: string,
    onMessage: (message: string) => void,
    onListening: () => void,
  ): Promise<void> {
    const listener = new Redis({
      ...connectionOptions(this.#config),
      autoResubscribe: false,
    })
    this.#listeners.push(listener)
    listener.on('error', (error) => this.#onLost(error))
    listener.on('message', (_channel, message: string) => onMessage(message))
    listener.on('ready', () => {
      listener.subscribe(this.key(channel)).then(onListening, (error) => {
        this.#logger.error('Valkey refused to be listened to', {
          detail: detailOf(error),
        })
      })
    })
    // It keeps trying on its own, and the client has logged why.
    await listener.connect().catch(() => undefined)
  }

  async close(): Promise<void> {
    this.#client.disconnect()
    for (const listener of this.#listeners) listener.disconnect()
  }

  /** Every try to connect again fails too; only the first is worth a line. */
  #onLost(error: unknown): void {
    if (this.#lost) return
    this.#lost = true
    this.#logger.error('Valkey cannot be reached', { detail: detailOf(error) })
  }

  #onReady(): void {
    if (this.#lost) this.#logger.info('Valkey can be reached again')
    this.#lost = false
  }
}
