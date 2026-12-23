import { useSuspenseQuery } from '@tanstack/react-query'
import { createFileRoute } from '@tanstack/react-router'

import { authOptionsQuery } from '@/features/auth/auth-options-query'
import { SignInPage } from '@/features/auth/sign-in-page'

export const Route = createFileRoute('/sign-in')({
  loader: async ({ context: { queryClient } }) => {
    await queryClient.ensureQueryData(authOptionsQuery)
  },
  component: SignInRoute,
})

function SignInRoute(): React.JSX.Element {
  const { data } = useSuspenseQuery(authOptionsQuery)
  return <SignInPage emailEnabled={data.emailEnabled} />
}
