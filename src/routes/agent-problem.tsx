import { createFileRoute } from '@tanstack/react-router'
import { z } from 'zod'

import { AgentProblemPage } from '@/features/agents/agent-problem-page'

const SearchSchema = z.object({
  error: z.string().min(1).optional().catch(undefined),
})

export const Route = createFileRoute('/agent-problem')({
  validateSearch: SearchSchema,
  head: () => ({ meta: [{ title: 'The agent could not connect · Lemonify' }] }),
  component: AgentProblemRoute,
})

function AgentProblemRoute(): React.JSX.Element {
  const { error } = Route.useSearch()
  return <AgentProblemPage error={error} />
}
