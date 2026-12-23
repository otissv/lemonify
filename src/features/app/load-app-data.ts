import { getKeybindings } from '@/features/keybindings/keybinding-functions'
import { defaultKeybindingsView } from '@/features/keybindings/keybindings-view'
import type { KeybindingsView } from '@/features/keybindings/keybindings-view'
import type { WorkflowView } from '@/server/services/workflow-service'
import { listWorkflows } from '@/features/workflows/workflow-functions'

export interface AppData {
  workflows: Array<WorkflowView>
  keybindings: KeybindingsView
}

/** What a signed-out visitor sees: nothing of their own, and the default keys. */
export function emptyAppData(): AppData {
  return {
    workflows: [],
    keybindings: defaultKeybindingsView(),
  }
}

/** What the server holds for the signed-in User: their workflows and key bindings. */
export async function loadAppData(): Promise<AppData> {
  const [workflows, keybindings] = await Promise.all([
    listWorkflows(),
    getKeybindings(),
  ])
  return { workflows, keybindings }
}
