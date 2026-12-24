import { useSuspenseQuery } from '@tanstack/react-query'
import { createFileRoute } from '@tanstack/react-router'

import { requestIn } from '@/features/agents/agent-request'
import { authOptionsQuery } from '@/features/auth/auth-options-query'
import { SignInPage } from '@/features/auth/sign-in-page'

export const Route = createFileRoute('/sign-in')({
  validateSearch: (search: Record<string, unknown>): { request?: string } => ({
    request: requestIn(search),
  }),
  loader: async ({ context: { queryClient } }) => {
    await queryClient.ensureQueryData(authOptionsQuery)
  },
  component: SignInRoute,
})

function SignInRoute(): React.JSX.Element {
  const { data } = useSuspenseQuery(authOptionsQuery)
  const { request } = Route.useSearch()
  return <SignInPage emailEnabled={data.emailEnabled} request={request} />
}
