import type { Actor } from '../domain/actor.ts'
import type { AgentDirectory, AgentToken } from '../domain/agent.ts'

export type NewAccount = {
  name: string
  email: string
  password: string
}

/**
 * What the app needs from the sign-in system. Better Auth is the one
 * implementation; services and middleware depend on this, so they can be
 * tested without it.
 */
export interface AuthGateway extends AgentDirectory {
  /** The signed-in User for a request's headers, or null. */
  getActor(headers: Headers): Promise<Actor | null>
  /** Creates an account; the caller must keep the password to itself. */
  signUp(account: NewAccount): Promise<{ userId: string }>
  /** Handles the sign-in routes under `/api/auth`. */
  handle(request: Request): Promise<Response>
  /**
   * Runs a request to the MCP endpoint whose token is good. Any other is
   * answered with how to get one, as is one whose `run` returns null: its
   * agent was removed.
   */
  withAgent(
    request: Request,
    run: (agent: AgentToken) => Promise<Response | null>,
  ): Promise<Response>
  close(): Promise<void>
}
