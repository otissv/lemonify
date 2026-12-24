import { CopyField } from '@/components/ui/copy-field'
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog'
import { MCP_PATH } from '@/features/agents/agent-addresses'
import { AgentList } from '@/features/agents/agent-list'
import { useUiStore } from '@/store/ui-store'

/** Account > Agents: how to connect one, and those that may act for the person (decision 23 of the API design). */
export function AgentsDialog(): React.JSX.Element {
  const open = useUiStore((state) => state.agentsOpen)
  const setOpen = useUiStore((state) => state.setAgentsOpen)
  return (
    <Dialog open={open} onOpenChange={setOpen}>
      {open && (
        <DialogContent className="flex max-h-[85vh] flex-col gap-4 sm:max-w-lg">
          <DialogHeader>
            <DialogTitle>Agents</DialogTitle>
            <DialogDescription>
              An AI agent can find, edit and export images for you. Give it this
              address, and you are asked to approve it when it connects.
            </DialogDescription>
          </DialogHeader>
          <div className="flex min-h-0 flex-1 flex-col gap-6 overflow-y-auto p-1">
            <CopyField
              label="Address for agents (MCP)"
              value={new URL(MCP_PATH, window.location.origin).href}
            />
            <AgentList />
          </div>
        </DialogContent>
      )}
    </Dialog>
  )
}
