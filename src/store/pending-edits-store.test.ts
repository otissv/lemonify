import { beforeEach, describe, expect, it } from 'vitest'

import type { KeybindingsFile } from '@/features/keybindings/keybindings-file'
import {
  shownKeybindings,
  usePendingEditsStore,
  withShownNames,
} from '@/store/pending-edits-store'
import { keybindingsView } from '@/features/keybindings/keybindings-view'
import { resetStores } from '@/store/reset-stores'

const SAVED = [
  { id: 'a', name: 'Alpha' },
  { id: 'b', name: 'Beta' },
]

describe('changes shown before the server has saved them', () => {
  beforeEach(() => {
    resetStores()
  })

  it('shows a name being saved in place of the saved one', () => {
    usePendingEditsStore.getState().startRename('b', 'Bravo')

    expect(
      withShownNames(SAVED, usePendingEditsStore.getState().names),
    ).toEqual([
      { id: 'a', name: 'Alpha' },
      { id: 'b', name: 'Bravo' },
    ])
  })

  it('gives back the same list when no name is being saved', () => {
    expect(withShownNames(SAVED, {})).toBe(SAVED)
  })

  it('stops showing a name once its save ends, but not a later one made meanwhile', () => {
    const { startRename, endRename } = usePendingEditsStore.getState()
    startRename('a', 'First')
    startRename('a', 'Second')

    endRename('a', 'First')
    expect(usePendingEditsStore.getState().names.a).toBe('Second')

    endRename('a', 'Second')
    expect(usePendingEditsStore.getState().names.a).toBeUndefined()
  })

  it('shows the key bindings being saved in place of the saved ones, until that save ends', () => {
    const saved = keybindingsView({ version: 1, bindings: {} }, null)
    const first: KeybindingsFile = {
      version: 1,
      bindings: { 'edit.undo': ['alt+u'] },
    }
    const second: KeybindingsFile = {
      version: 1,
      bindings: { 'edit.undo': ['alt+v'] },
    }
    const { startKeybindings, endKeybindings } = usePendingEditsStore.getState()
    startKeybindings(first)
    startKeybindings(second)
    endKeybindings(first)

    const shown = shownKeybindings(
      saved,
      usePendingEditsStore.getState().keybindings,
    )
    expect(shown.overrides).toBe(second)
    expect(shown.effective['edit.undo']).toEqual(['alt+v'])

    endKeybindings(second)
    expect(
      shownKeybindings(saved, usePendingEditsStore.getState().keybindings),
    ).toBe(saved)
  })
})
