import { mutationOptions, queryOptions } from '@tanstack/react-query'
import type { QueryClient } from '@tanstack/react-query'

import { answerAgent, whoAsks } from '@/features/agents/approval-client'
import { listAgents, removeAgent } from '@/features/agents/agents-client'
import { changesSettled } from '@/lib/query-settled'

const CHANGES = ['agents', 'change'] as const

/** Read again each time the list is opened: nothing tells a tab that an agent was used. */
export const agentsQuery = queryOptions({
  queryKey: ['agents'] as const,
  queryFn: ({ signal }) => listAgents(signal),
  staleTime: 0,
})

/** Who asks to act for the person, by the address it is known by. */
export const askingAgentQuery = (address: string) =>
  queryOptions({
    queryKey: ['asking-agent', address] as const,
    queryFn: ({ signal }) => whoAsks(address, signal),
  })

export const answerAgentOptions = mutationOptions({ mutationFn: answerAgent })

const { queryKey } = agentsQuery

/** Takes the agent out of the list at once; the list is read again when it could not be removed. */
export function removeAgentOptions(client: QueryClient) {
  return mutationOptions({
    mutationKey: CHANGES,
    mutationFn: (id: string) => removeAgent(id),
    onMutate: async (id) => {
      await client.cancelQueries({ queryKey })
      client.setQueryData(queryKey, (agents) =>
        agents?.filter((agent) => agent.id !== id),
      )
    },
    onError: () => client.invalidateQueries({ queryKey }),
  })
}

/** Agents were approved or removed somewhere else: reads them again once none are being removed here. */
export async function agentsChanged(client: QueryClient): Promise<void> {
  await changesSettled(client, CHANGES)
  await client.invalidateQueries({ queryKey })
}
