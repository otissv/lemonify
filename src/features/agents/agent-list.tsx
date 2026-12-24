import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { useCallback, useState } from 'react'

import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from '@/components/ui/alert-dialog'
import { Button } from '@/components/ui/button'
import type { AgentView } from '@/features/agents/agent'
import {
  agentsQuery,
  removeAgentOptions,
} from '@/features/agents/agents-queries'
import { ACCESS_LABELS } from '@/features/api-keys/access-choices'
import { errorMessage } from '@/lib/error-message'
import { relativeTime } from '@/lib/relative-time'

const LOAD_FAILED = 'Your agents could not be loaded.'
const REMOVE_FAILED = 'The agent could not be removed.'

function usedText(lastUsedAt: string | null): string {
  return lastUsedAt === null
    ? 'Never used'
    : `Last used ${relativeTime(lastUsedAt, new Date())}`
}

interface AgentRowProps {
  agent: AgentView
  onRemove: (agent: AgentView) => void
}

function AgentRow({ agent, onRemove }: AgentRowProps): React.JSX.Element {
  const { name, address, access, lastUsedAt } = agent
  const handleRemove = useCallback((): void => {
    onRemove(agent)
  }, [agent, onRemove])

  return (
    <li className="flex items-center gap-3 py-2">
      <div className="flex min-w-0 flex-1 flex-col gap-0.5">
        <span className="truncate text-body-md" title={name}>
          {name}
        </span>
        <span
          className="truncate text-caption text-muted-foreground"
          title={address}
        >
          {address}
        </span>
        <span className="text-caption text-muted-foreground">
          {ACCESS_LABELS[access]} · {usedText(lastUsedAt)}
        </span>
      </div>
      <Button
        variant="outline"
        size="sm"
        aria-label={`Remove ${name}`}
        onClick={handleRemove}
      >
        Remove
      </Button>
    </li>
  )
}

interface RemoveAgentDialogProps {
  agent: AgentView
  onOpenChange: (open: boolean) => void
  onConfirm: () => void
}

function RemoveAgentDialog({
  agent,
  onOpenChange,
  onConfirm,
}: RemoveAgentDialogProps): React.JSX.Element {
  return (
    <AlertDialog open onOpenChange={onOpenChange}>
      <AlertDialogContent>
        <AlertDialogHeader>
          <AlertDialogTitle>Remove {agent.name}?</AlertDialogTitle>
          <AlertDialogDescription>
            It can no longer act for you, from this moment. What it made stays.
            To use it again, connect it again.
          </AlertDialogDescription>
        </AlertDialogHeader>
        <AlertDialogFooter>
          <AlertDialogCancel>Keep it</AlertDialogCancel>
          <AlertDialogAction onClick={onConfirm}>
            Remove agent
          </AlertDialogAction>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  )
}

/** The agents the person approved, each with a way to remove it. */
export function AgentList(): React.JSX.Element {
  const { data: agents, isError, error } = useQuery(agentsQuery)
  const remove = useMutation(removeAgentOptions(useQueryClient()))
  const { mutate } = remove
  const [asking, setAsking] = useState<AgentView | null>(null)

  const handleOpenChange = useCallback((open: boolean): void => {
    if (!open) setAsking(null)
  }, [])

  const handleConfirm = useCallback((): void => {
    if (asking !== null) mutate(asking.id)
    setAsking(null)
  }, [asking, mutate])

  return (
    <section aria-label="Your agents" className="flex flex-col gap-1">
      <h3 className="text-body-md font-medium">Your agents</h3>
      {isError && (
        <p role="alert" className="text-caption text-destructive">
          {errorMessage(error, LOAD_FAILED)}
        </p>
      )}
      {remove.isError && (
        <p role="alert" className="text-caption text-destructive">
          {errorMessage(remove.error, REMOVE_FAILED)}
        </p>
      )}
      {agents === undefined && !isError && (
        <p role="status" className="text-caption text-muted-foreground">
          Loading your agents…
        </p>
      )}
      {agents?.length === 0 && (
        <p className="text-caption text-muted-foreground">
          You have approved no agents.
        </p>
      )}
      <ul className="divide-y">
        {agents?.map((agent) => (
          <AgentRow key={agent.id} agent={agent} onRemove={setAsking} />
        ))}
      </ul>
      {asking !== null && (
        <RemoveAgentDialog
          agent={asking}
          onOpenChange={handleOpenChange}
          onConfirm={handleConfirm}
        />
      )}
    </section>
  )
}
