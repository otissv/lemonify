import type { KeyAccess } from '@/features/api-keys/api-key'

import type { Actor } from './actor.ts'

/** What an access token says once its signature, issuer, audience and end are checked. */
export type AgentToken = {
  userId: string
  /** The web address the agent is known by. */
  address: string
  scopes: string[]
  /** When it was given, in seconds. */
  issuedAt: number
}

/** Who an agent acts for, and what it may do for them. */
export type AgentHolder = {
  actor: Actor
  agentId: string
  /** What the agent calls itself. */
  name: string
  access: KeyAccess
}

/** Finds who approved an agent. */
export interface AgentReader {
  /** Null for an agent that was never approved, or was removed since the token was given. */
  holderOf(token: AgentToken): Promise<AgentHolder | null>
}

/** Finds out who an agent says it is, from the address it is known by. */
export interface AgentDirectory {
  /** Null when nothing at the address says so. */
  findAgent(address: string): Promise<{ name: string } | null>
}
