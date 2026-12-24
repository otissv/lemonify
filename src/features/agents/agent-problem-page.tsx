import { Button } from '@/components/ui/button'
import { StandalonePage, StandaloneTitle } from '@/features/app/standalone-page'

const OTHERWISE =
  'What the app sent was not a request Lemonify can answer. Go back to the app and connect again.'

/** By the code Better Auth gives; its own words are for the makers of agents, and an address can say anything. */
const REASONS: ReadonlyMap<string, string> = new Map([
  [
    'invalid_client',
    'Lemonify could not find out who the app is. An app must publish who it is at a web address, and this one does not, or its address did not answer. Try again later, or ask who makes it.',
  ],
  ['client_disabled', 'This app may no longer connect to Lemonify.'],
  [
    'invalid_redirect',
    'The app asked to go back to an address it does not publish as its own, so nothing was passed on to it.',
  ],
])

interface AgentProblemPageProps {
  /** The code in the address. */
  error: string | undefined
}

/** Where a person is told that an agent could not ask, when there is nowhere safe to send them back to. */
export function AgentProblemPage({
  error,
}: AgentProblemPageProps): React.JSX.Element {
  return (
    <StandalonePage>
      <StandaloneTitle>The agent could not connect</StandaloneTitle>
      <p className="text-body-md">{REASONS.get(error ?? '') ?? OTHERWISE}</p>
      <p className="text-body-md">It was given nothing of yours.</p>
      <Button asChild>
        <a href="/">Open Lemonify</a>
      </Button>
    </StandalonePage>
  )
}
