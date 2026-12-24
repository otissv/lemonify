import { screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { act } from 'react'
import { beforeEach, describe, expect, it, vi } from 'vitest'

import type { AgentView } from '@/features/agents/agent'
import { listAgents, removeAgent } from '@/features/agents/agents-client'
import { AgentsDialog } from '@/features/agents/agents-dialog'
import { resetStores } from '@/store/reset-stores'
import { useUiStore } from '@/store/ui-store'
import { renderWithQuery } from '@/test/render-with-query'

vi.mock('@/features/agents/agents-client', () => ({
  listAgents: vi.fn(),
  removeAgent: vi.fn(),
}))

const list = vi.mocked(listAgents)
const remove = vi.mocked(removeAgent)

const HELPER: AgentView = {
  id: 'a1',
  name: 'Helper',
  address: 'https://agent.example/client.json',
  access: 'read',
  approvedAt: '2026-01-01T00:00:00.000Z',
  lastUsedAt: null,
}

function open(): void {
  renderWithQuery(<AgentsDialog />)
  act(() => {
    useUiStore.getState().setAgentsOpen(true)
  })
}

async function removeHelper(answer: string): Promise<void> {
  await userEvent.click(
    await screen.findByRole('button', { name: 'Remove Helper' }),
  )
  await userEvent.click(
    within(screen.getByRole('alertdialog')).getByRole('button', {
      name: answer,
    }),
  )
}

beforeEach(() => {
  resetStores()
  vi.resetAllMocks()
  list.mockResolvedValue([HELPER])
})

describe('AgentsDialog', () => {
  it('reads nothing until it is opened', () => {
    renderWithQuery(<AgentsDialog />)
    expect(list).not.toHaveBeenCalled()
  })

  it('gives the address to connect an agent with', () => {
    open()
    expect(screen.getByLabelText('Address for agents (MCP)')).toHaveValue(
      `${window.location.origin}/mcp`,
    )
  })

  it('lists the approved agents with who they are, what they may do and when they were used', async () => {
    open()
    expect(screen.getByText('Loading your agents…')).toBeInTheDocument()
    const row = await screen.findByRole('listitem')
    expect(row).toHaveTextContent('Helper')
    expect(row).toHaveTextContent(HELPER.address)
    expect(row).toHaveTextContent('Read only · Never used')
  })

  it('removes one only after asking', async () => {
    remove.mockResolvedValue(undefined)
    open()
    await removeHelper('Keep it')
    expect(remove).not.toHaveBeenCalled()
    await removeHelper('Remove agent')
    expect(remove).toHaveBeenCalledWith('a1')
    expect(
      await screen.findByText('You have approved no agents.'),
    ).toBeInTheDocument()
  })

  it('puts one back that could not be removed, and says why', async () => {
    remove.mockRejectedValue(new Error('The server is busy.'))
    open()
    await removeHelper('Remove agent')
    expect(await screen.findByRole('alert')).toHaveTextContent(
      'The server is busy.',
    )
    expect(await screen.findByRole('listitem')).toHaveTextContent('Helper')
  })

  it('says when they could not be loaded', async () => {
    list.mockRejectedValue(new Error('down'))
    open()
    expect(await screen.findByRole('alert')).toHaveTextContent('down')
  })
})
