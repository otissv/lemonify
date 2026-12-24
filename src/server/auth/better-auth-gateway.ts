import { APIError } from 'better-auth/api'
import pg from 'pg'

import type { DatabaseConfig } from '../config/config.ts'
import { connectionSettings } from '../database/connection.ts'
import type { Actor } from '../domain/actor.ts'
import type { AgentToken } from '../domain/agent.ts'
import { ValidationError } from '../errors.ts'
import { AgentSignIn } from './agent-sign-in.ts'
import type { AuthGateway, NewAccount } from './auth-gateway.ts'
import { createAccountInstance, createAuthInstance } from './auth-instance.ts'
import type { AuthInstanceOptions } from './auth-instance.ts'
import { withWholeRequests } from './whole-requests.ts'

export type BetterAuthGatewayOptions = AuthInstanceOptions & {
  database: DatabaseConfig
}

const CLIENT_ERROR_STATUSES = new Set([400, 401, 403, 409, 422, 429])

/**
 * Better Auth keeps its own pool on the database, next to Knex's, with the
 * driver's own ways of reading values, which it expects. Its tables come from
 * the migrations, not from Better Auth, so there is one migration history.
 */
export class BetterAuthGateway implements AuthGateway {
  readonly #pool: pg.Pool
  readonly #auth: ReturnType<typeof createAuthInstance>
  /** Creates accounts for trusted callers, so it never sends mail. */
  readonly #accounts: ReturnType<typeof createAccountInstance>
  readonly #agents: AgentSignIn
  readonly #siteUrl: string

  constructor(options: BetterAuthGatewayOptions) {
    this.#pool = new pg.Pool({
      ...connectionSettings(options.database),
      max: options.database.poolSize,
    })
    this.#auth = createAuthInstance(this.#pool, options)
    this.#accounts = createAccountInstance(this.#pool, {
      ...options,
      email: null,
    })
    this.#agents = new AgentSignIn(this.#auth, options.baseUrl)
    this.#siteUrl = options.baseUrl
  }

  async getActor(headers: Headers): Promise<Actor | null> {
    const session = await this.#auth.api.getSession({ headers })
    if (session === null) return null
    return { userId: session.user.id, name: session.user.name }
  }

  /**
   * For callers that vouch for the address, such as the command line: the
   * account is confirmed from the start and no email is sent. People sign up
   * through the website's own route, which does confirm.
   */
  async signUp(account: NewAccount): Promise<{ userId: string }> {
    try {
      const created = await this.#accounts.api.signUpEmail({ body: account })
      await this.#pool.query(
        'UPDATE "user" SET "emailVerified" = true WHERE id = $1',
        [created.user.id],
      )
      return { userId: created.user.id }
    } catch (error) {
      if (
        error instanceof APIError &&
        CLIENT_ERROR_STATUSES.has(Number(error.statusCode))
      ) {
        throw new ValidationError(error.message, { cause: error })
      }
      throw error
    }
  }

  async handle(request: Request): Promise<Response> {
    return withWholeRequests(await this.#auth.handler(request), this.#siteUrl)
  }

  withAgent(
    request: Request,
    run: (agent: AgentToken) => Promise<Response | null>,
  ): Promise<Response> {
    return this.#agents.withAgent(request, run)
  }

  findAgent(address: string): Promise<{ name: string } | null> {
    return this.#agents.findAgent(address)
  }

  close(): Promise<void> {
    return this.#pool.end()
  }
}
