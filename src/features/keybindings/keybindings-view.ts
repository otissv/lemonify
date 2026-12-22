import { z } from 'zod'

import { DEFAULT_KEYBINDINGS } from '@/features/keybindings/defaults'
import {
  checkedFileShape,
  effectiveBindings,
} from '@/features/keybindings/keybindings-file'
import type { KeybindingsFile } from '@/features/keybindings/keybindings-file'

export const keybindingsViewSchema = z.object({
  /** What the User changed from the defaults. */
  overrides: checkedFileShape,
  /** The keys in force, for every action. */
  effective: z.record(z.string(), z.array(z.string())),
  /** When the changes were last saved; null while the User has none. */
  updatedAt: z.string().nullable(),
})

export type KeybindingsView = z.infer<typeof keybindingsViewSchema>

export const NO_OVERRIDES: KeybindingsFile = { version: 1, bindings: {} }

/** The keys of a User who has changed nothing. */
export function defaultKeybindingsView(): KeybindingsView {
  return {
    overrides: NO_OVERRIDES,
    effective: effectiveBindings(DEFAULT_KEYBINDINGS, NO_OVERRIDES),
    updatedAt: null,
  }
}

export function keybindingsView(
  overrides: KeybindingsFile,
  updatedAt: string | null,
): KeybindingsView {
  return {
    overrides,
    effective: effectiveBindings(DEFAULT_KEYBINDINGS, overrides),
    updatedAt,
  }
}
