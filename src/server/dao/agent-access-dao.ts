export type AgentRecord = {
  id: string
  ownerId: string
  name: string
  /** The web address the agent is known by. */
  address: string
  /** The scopes its owner agreed to. */
  scopes: string[]
  approvedAt: string
  lastUsedAt: string | null
}

export type NewApproval = {
  id: string
  ownerId: string
  address: string
  scopes: string[]
  /** What the scopes are for: the address of the MCP endpoint. */
  resource: string
  now: string
}

/**
 * The agents each User approved. Better Auth writes an approval when the User
 * gives it on the website and signs agents in by it; this reads the same rows.
 */
export interface AgentAccessDao {
  /** The owner's agents, newest first. */
  listByOwner(ownerId: string): Promise<AgentRecord[]>
  find(ownerId: string, address: string): Promise<AgentRecord | null>
  /** Approves an agent that is known already, or changes what an approved one may do. */
  approve(approval: NewApproval): Promise<AgentRecord>
  /** Says the agent was used at `usedAt`. */
  markUsed(id: string, usedAt: string): Promise<void>
  /** Takes the approval away with every token it gave. Returns the agent that went, or null when the owner had no such agent. */
  remove(ownerId: string, id: string): Promise<AgentRecord | null>
  /** Deletes tokens that ended before `now`, and agents nobody approved that were last seen before `unusedSince`. Returns how many rows went. */
  sweep(now: string, unusedSince: string): Promise<number>
}
