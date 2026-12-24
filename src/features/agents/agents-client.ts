import type { AgentView } from '@/features/agents/agent'
import { appApi } from '@/features/api/app-api'

/** The website's calls to the agents of the API. */

export function listAgents(signal?: AbortSignal): Promise<AgentView[]> {
  return appApi.agents.list(undefined, { signal })
}

export async function removeAgent(id: string): Promise<void> {
  await appApi.agents.remove({ params: { id } })
}
