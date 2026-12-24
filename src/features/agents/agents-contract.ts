import { z } from 'zod'

import { agentSchema } from '@/features/agents/agent'
import { idParams } from '@/features/api/described'
import { endpoint } from '@/features/api/endpoint'

const AGENTS = {
  inputStructure: 'detailed',
  tags: ['Agents'],
  isPersonOnly: true,
} as const

/** The agents a person approved over OAuth, which only they can see or remove: no key and no agent can. */
export const agentsContract = {
  list: endpoint({
    ...AGENTS,
    method: 'GET',
    path: '/agents',
    summary: 'The agents you approved, newest first',
    description:
      'An agent acts for you over MCP, at /mcp. You approve it on the website when it first asks.',
  }).output(z.array(agentSchema)),
  remove: endpoint(
    {
      ...AGENTS,
      method: 'DELETE',
      path: '/agents/{id}',
      summary: 'Removes an agent, which is refused from then on',
      successStatus: 204,
    },
    ['not_found'],
  ).input(z.object({ params: idParams })),
}
