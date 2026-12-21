import { useMemo } from 'react'
import { create } from 'zustand'

import type { KeybindingsFile } from '@/features/keybindings/keybindings-file'
import { keybindingsView } from '@/features/keybindings/keybindings-view'
import type { KeybindingsView } from '@/features/keybindings/keybindings-view'

type Keyed<T> = Readonly<Record<string, T | undefined>>

interface PendingEditsData {
  /** Names of documents and workflows being saved, by id, shown in place of the saved ones (decision 10 of the browser preview to-do). */
  names: Keyed<string>
  /** The key bindings being saved, shown in place of the saved ones. */
  keybindings: KeybindingsFile | undefined
}

interface PendingEditsActions {
  startRename: (id: string, name: string) => void
  /** The save of `name` ended, kept or refused; a name given after it stays shown. */
  endRename: (id: string, name: string) => void
  startKeybindings: (file: KeybindingsFile) => void
  /** The save of `file` ended, kept or refused; a file given after it stays shown. */
  endKeybindings: (file: KeybindingsFile) => void
}

export type PendingEditsState = PendingEditsData & PendingEditsActions

export const INITIAL_PENDING_EDITS_STATE: Readonly<PendingEditsData> = {
  names: {},
  keybindings: undefined,
}

/**
 * Changes outside a pipeline that the browser knows the result of, shown at
 * once while the server saves them. When a save ends the page reads the
 * server's state again, so the change stays (kept) or goes (refused).
 */
export const usePendingEditsStore = create<PendingEditsState>()((set) => ({
  ...INITIAL_PENDING_EDITS_STATE,
  startRename: (id, name) => {
    set(({ names }) => ({ names: { ...names, [id]: name } }))
  },
  endRename: (id, name) => {
    set(({ names }) => {
      if (names[id] !== name) return {}
      const { [id]: _ended, ...rest } = names
      return { names: rest }
    })
  },
  startKeybindings: (file) => {
    set({ keybindings: file })
  },
  endKeybindings: (file) => {
    set(({ keybindings }) =>
      keybindings === file ? { keybindings: undefined } : {},
    )
  },
}))

/** The list with each name being saved in place of the saved one; the same list when none is. */
export function withShownNames<T extends { id: string; name: string }>(
  items: ReadonlyArray<T>,
  names: Keyed<string>,
): ReadonlyArray<T> {
  if (!items.some(({ id }) => names[id] !== undefined)) return items
  const shown: T[] = []
  for (const item of items) {
    const name = names[item.id]
    shown.push(name === undefined ? item : { ...item, name })
  }
  return shown
}

/** A list of documents or workflows as shown, each name being saved in place of the saved one. */
export function useShownNames<T extends { id: string; name: string }>(
  items: ReadonlyArray<T>,
): ReadonlyArray<T> {
  const names = usePendingEditsStore((state) => state.names)
  return useMemo(() => withShownNames(items, names), [items, names])
}

/** The name of one document or workflow as shown: the one being saved, or the saved one. */
export function useShownName(id: string, saved: string): string {
  return usePendingEditsStore((state) => state.names[id]) ?? saved
}

/** The key bindings in force as shown: those being saved, or the saved ones. */
export function shownKeybindings(
  saved: KeybindingsView,
  pending: KeybindingsFile | undefined,
): KeybindingsView {
  return pending === undefined
    ? saved
    : keybindingsView(pending, saved.updatedAt)
}

export function useShownKeybindings(saved: KeybindingsView): KeybindingsView {
  const pending = usePendingEditsStore((state) => state.keybindings)
  return useMemo(() => shownKeybindings(saved, pending), [saved, pending])
}
