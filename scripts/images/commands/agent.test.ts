import { describe, expect, it } from 'vitest'

import type { AgentView } from '../../../src/features/agents/agent.ts'
import { agentApproveCommand, agentListCommand } from './agent.ts'

const AGENT: AgentView = {
  id: 'a1',
  name: 'Helper',
  address: 'https://agent.example/client.json',
  access: 'read',
  approvedAt: '2026-01-01T00:00:00.000Z',
  lastUsedAt: null,
}

describe('agent list', () => {
  it('says who each agent is, what it may do and when it was last used', () => {
    const used = { ...AGENT, lastUsedAt: '2026-02-01T00:00:00.000Z' }
    expect(agentListCommand.format({ agents: [AGENT, used] })).toBe(
      [
        'a1  Helper  read  https://agent.example/client.json  never used',
        'a1  Helper  read  https://agent.example/client.json  last used 2026-02-01T00:00:00.000Z',
      ].join('\n'),
    )
    expect(agentListCommand.format({ agents: [] })).toBe(
      'You have approved no agents.',
    )
  })
})

describe('agent approve', () => {
  it('lets an agent only read unless told otherwise', () => {
    expect(agentApproveCommand.parse([AGENT.address])).toMatchObject({
      options: { address: AGENT.address, access: 'read' },
    })
    expect(
      agentApproveCommand.parse([AGENT.address, '--access', 'full']),
    ).toMatchObject({ options: { access: 'full' } })
  })
})
