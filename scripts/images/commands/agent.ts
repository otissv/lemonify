import { z } from 'zod'

import type { AgentView } from '../../../src/features/agents/agent.ts'
import { KeyAccess } from '../../../src/features/api-keys/api-key.ts'
import { defineAppCommand } from '../app-command.ts'

const NEVER = 'never used'

function lineOf({ id, name, access, address, lastUsedAt }: AgentView): string {
  const used = lastUsedAt === null ? NEVER : `last used ${lastUsedAt}`
  return `${id}  ${name}  ${access}  ${address}  ${used}`
}

export const agentListCommand = defineAppCommand({
  name: 'agent list',
  summary: 'List the AI agents you approved',
  synopsis: '',
  help: `Lists the agents that may act for you over MCP, newest first: the id, the name
the agent gives itself, what it may do, the address it is known by and when it
was last used, to about a minute.`,
  shape: {},
  async run({ app, actor }) {
    return { agents: await app.agents.list(actor) }
  },
  format: ({ agents }) =>
    agents.length === 0
      ? 'You have approved no agents.'
      : agents.map((agent) => lineOf(agent)).join('\n'),
})

export const agentApproveCommand = defineAppCommand({
  name: 'agent approve',
  summary: 'Approve an AI agent before it asks',
  synopsis: '<address> [--access read|full]',
  help: `Approves an agent, so that it need not ask you on the website when it signs in.
The address is the https:// address the agent is known by, which its own
instructions give. An agent that is approved already gets the access given here
instead. If it asks for more than you gave, the website asks you.

Options:
  --access <what>      read (default): see everything of yours and change
                       nothing. full: all you can do, but for your keys, your
                       agents and your account`,
  shape: {
    address: z.string(),
    access: z.enum(KeyAccess).default(KeyAccess.Read),
  },
  positionals: ['address'],
  flags: { access: { type: 'string' } },
  async run({ app, actor, options: { address, access } }) {
    return { agent: await app.agents.approve(actor, { address, access }) }
  },
  format: ({ agent }) => `Approved.\n${lineOf(agent)}`,
})

export const agentRemoveCommand = defineAppCommand({
  name: 'agent remove',
  summary: 'Remove an AI agent you approved',
  synopsis: '<agentId>',
  help: 'Removes an agent. It is refused from then on, until you approve it again. `agent list` shows the ids.',
  shape: { agentId: z.string().min(1) },
  positionals: ['agentId'],
  async run({ app, actor, options: { agentId } }) {
    await app.agents.remove(actor, agentId)
    return { removed: agentId }
  },
  format: ({ removed }) => `Removed ${removed}.`,
})
