import type { z } from 'zod'

import { appApi } from '@/features/api/app-api'
import type { keybindingsChangeShape } from '@/features/keybindings/keybindings-file'
import type { KeybindingsView } from '@/features/keybindings/keybindings-view'

/** The website's calls to the keyboard shortcuts of the API. */

export function getKeybindings(): Promise<KeybindingsView> {
  return appApi.keybindings.get()
}

/** Replaces everything the person changed. */
export function saveKeybindings(
  change: z.input<typeof keybindingsChangeShape>,
): Promise<KeybindingsView> {
  return appApi.keybindings.save(change)
}
