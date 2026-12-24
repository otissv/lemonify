import { z } from 'zod'

import { KeyAccess } from '@/features/api-keys/api-key'

/** What an agent asks for, as OAuth names it. `write` holds `read`. */
export const AgentScope = {
  /** Look at everything that is the person's, and change nothing. */
  Read: 'read',
  /** Everything the person can do, but for their keys, their agents and their account. */
  Write: 'write',
} as const

export type AgentScope = (typeof AgentScope)[keyof typeof AgentScope]

/** Lets an agent stay signed in: with it, it is given a token to get the next one with. */
export const STAY_SIGNED_IN_SCOPE = 'offline_access'

/** What the scopes a person agreed to let an agent do. */
export function accessOfScopes(scopes: ReadonlyArray<string>): KeyAccess {
  return scopes.includes(AgentScope.Write) ? KeyAccess.Full : KeyAccess.Read
}

/** An agent the person approved. */
export const agentSchema = z.object({
  id: z.string(),
  /** What it calls itself. */
  name: z.string(),
  /** The web address it is known by, whose owner says who it is. */
  address: z.string(),
  access: z.enum(KeyAccess),
  approvedAt: z.iso.datetime(),
  /** To about a minute; null while it has never been used. */
  lastUsedAt: z.iso.datetime().nullable(),
})

export type AgentView = z.infer<typeof agentSchema>

const MAX_ADDRESS_LENGTH = 2000
const BAD_ADDRESS =
  'Give the web address the agent is known by, which starts with https://.'

/** An agent to approve before it asks. */
export const approvedAgentSchema = z.strictObject({
  address: z
    .url({ protocol: /^https$/, error: BAD_ADDRESS })
    .max(MAX_ADDRESS_LENGTH, BAD_ADDRESS),
  access: z.enum(KeyAccess, 'Choose what the agent may do: read or full.'),
})
