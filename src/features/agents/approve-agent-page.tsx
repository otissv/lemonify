import { useMutation, useQuery } from '@tanstack/react-query'
import { useCallback, useState } from 'react'

import { Button } from '@/components/ui/button'
import {
  AgentScope,
  STAY_SIGNED_IN_SCOPE,
  accessOfScopes,
} from '@/features/agents/agent'
import {
  answerAgentOptions,
  askingAgentQuery,
} from '@/features/agents/agents-queries'
import {
  isOpen,
  placeOf,
  readRequest,
  returnsToOwnComputer,
} from '@/features/agents/agent-request'
import type { AgentRequest } from '@/features/agents/agent-request'
import { StandalonePage, StandaloneTitle } from '@/features/app/standalone-page'
import { AccessChoices } from '@/features/api-keys/access-choices'
import { KeyAccess } from '@/features/api-keys/api-key'
import { errorMessage } from '@/lib/error-message'

const ACCESS_NOTES: Readonly<Record<KeyAccess, string>> = {
  [KeyAccess.Read]: 'Looks at everything of yours and changes nothing.',
  [KeyAccess.Full]:
    'Does all you can do, but for your keys, your agents and your account. You are asked before it deletes anything.',
}
const NOT_KNOWN = 'Lemonify could not find out who is asking.'
const NOT_ANSWERED = 'Your answer could not be passed on.'

/** What the person allows, of what the agent asked for. */
function allowedScopes(
  asked: ReadonlyArray<string>,
  access: KeyAccess,
): string[] {
  return asked.filter(
    (scope) =>
      scope === AgentScope.Read ||
      scope === STAY_SIGNED_IN_SCOPE ||
      (scope === AgentScope.Write && access === KeyAccess.Full),
  )
}

function OutOfDate(): React.JSX.Element {
  return (
    <StandalonePage>
      <StandaloneTitle>This request is over</StandaloneTitle>
      <p className="text-body-md">
        An agent’s request can be answered for ten minutes. Go back to the app
        and connect again.
      </p>
      <Button asChild>
        <a href="/">Open Lemonify</a>
      </Button>
    </StandalonePage>
  )
}

interface AskedByProps {
  request: AgentRequest
}

/** What the person can check the agent by: names can be made up, these addresses cannot. */
function AskedBy({ request }: AskedByProps): React.JSX.Element {
  const { address, returnsTo } = request
  return (
    <>
      <dl className="grid grid-cols-[auto_1fr] gap-x-4 gap-y-2 text-body-md">
        <dt className="text-muted-foreground">Published by</dt>
        <dd className="min-w-0 break-all" title={address.href}>
          {address.host}
        </dd>
        <dt className="text-muted-foreground">Goes back to</dt>
        <dd className="min-w-0 break-all">{placeOf(returnsTo)}</dd>
      </dl>
      {returnsToOwnComputer(returnsTo) && (
        <p role="note" className="rounded-md border p-3 text-body-md">
          This goes back to a program on your own computer, and Lemonify cannot
          tell which. Approve it only if you have just connected it yourself.
        </p>
      )}
    </>
  )
}

interface ApprovalProps {
  request: AgentRequest
  /** The request as it came, which is what is answered. */
  signed: string
  person: string
}

function Approval({
  request,
  signed,
  person,
}: ApprovalProps): React.JSX.Element {
  const { address, scopes } = request
  const agent = useQuery(askingAgentQuery(address.href))
  const answer = useMutation(answerAgentOptions)
  const { mutate } = answer
  const [access, setAccess] = useState<KeyAccess>(() => accessOfScopes(scopes))
  const canChoose =
    scopes.includes(AgentScope.Read) && scopes.includes(AgentScope.Write)
  const isAnswered = answer.isPending || answer.isSuccess

  const handleApprove = useCallback((): void => {
    mutate({ request: signed, scopes: allowedScopes(scopes, access) })
  }, [access, mutate, scopes, signed])
  const handleRefuse = useCallback((): void => {
    mutate({ request: signed, scopes: null })
  }, [mutate, signed])

  if (agent.isError) {
    return (
      <StandalonePage>
        <StandaloneTitle>Who is asking?</StandaloneTitle>
        <p role="alert" className="text-body-md text-destructive">
          {errorMessage(agent.error, NOT_KNOWN)}
        </p>
        <AskedBy request={request} />
        <Button variant="outline" onClick={handleRefuse} disabled={isAnswered}>
          Refuse
        </Button>
      </StandalonePage>
    )
  }
  if (agent.data === undefined) {
    return (
      <StandalonePage>
        <p role="status" className="text-body-md text-muted-foreground">
          Finding out who is asking…
        </p>
      </StandalonePage>
    )
  }
  return (
    <StandalonePage>
      <StandaloneTitle>Let {agent.data} act for you?</StandaloneTitle>
      <p className="text-body-md">
        This AI agent asks to use Lemonify as {person}.
      </p>
      <AskedBy request={request} />
      {canChoose ? (
        <AccessChoices
          label="What the agent may do"
          notes={ACCESS_NOTES}
          value={access}
          onValueChange={setAccess}
        />
      ) : (
        <p className="text-body-md">{ACCESS_NOTES[access]}</p>
      )}
      <p className="text-caption text-muted-foreground">
        You can remove it at any time, under Account, Agents.
      </p>
      {answer.isError && (
        <p role="alert" className="text-body-md text-destructive">
          {errorMessage(answer.error, NOT_ANSWERED)}
        </p>
      )}
      <div className="flex justify-end gap-2">
        <Button variant="outline" onClick={handleRefuse} disabled={isAnswered}>
          Refuse
        </Button>
        <Button onClick={handleApprove} disabled={isAnswered}>
          Approve
        </Button>
      </div>
      <p
        role="status"
        className="text-caption text-muted-foreground empty:hidden"
      >
        {answer.isSuccess && `Going back to ${placeOf(request.returnsTo)}…`}
      </p>
    </StandalonePage>
  )
}

interface ApproveAgentPageProps {
  /** From the address: what the agent asked for, signed by the server. */
  request: string | undefined
  /** The name of whoever is signed in. */
  person: string
}

/** Where a person decides whether an agent may act for them (decision 23 of the API design). */
export function ApproveAgentPage({
  request,
  person,
}: ApproveAgentPageProps): React.JSX.Element {
  const asked = request === undefined ? null : readRequest(request)
  if (request === undefined || !isOpen(asked)) return <OutOfDate />
  return <Approval request={asked} signed={request} person={person} />
}
