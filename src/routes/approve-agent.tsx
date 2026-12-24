import { createFileRoute, getRouteApi } from '@tanstack/react-router'

import { requestIn } from '@/features/agents/agent-request'
import { ApproveAgentPage } from '@/features/agents/approve-agent-page'

const rootRoute = getRouteApi('__root__')

export const Route = createFileRoute('/approve-agent')({
  validateSearch: (search: Record<string, unknown>): { request?: string } => ({
    request: requestIn(search),
  }),
  head: () => ({ meta: [{ title: 'Approve an agent · Lemonify' }] }),
  component: ApproveAgentRoute,
})

function ApproveAgentRoute(): React.JSX.Element {
  const { request } = Route.useSearch()
  const { actor } = rootRoute.useRouteContext()
  return <ApproveAgentPage request={request} person={actor?.name ?? ''} />
}
