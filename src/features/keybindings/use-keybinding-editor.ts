import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { useCallback, useState } from 'react'

import type { KeybindingsFile } from '@/features/keybindings/keybindings-file'
import {
  keybindingsQuery,
  saveKeybindingsOptions,
} from '@/features/keybindings/keybindings-queries'
import { defaultKeybindingsView } from '@/features/keybindings/keybindings-view'
import type { KeybindingsView } from '@/features/keybindings/keybindings-view'
import { errorMessage } from '@/lib/error-message'

const SAVE_FAILED = 'The key bindings could not be saved.'
const DEFAULTS = defaultKeybindingsView()

export interface KeybindingEditor {
  view: KeybindingsView
  /** Why the last save was refused, until the next one. */
  error: string | undefined
  saving: boolean
  /** Saves the whole set of changes. Resolves to whether it was saved. */
  save: (file: KeybindingsFile) => Promise<boolean>
  clearError: () => void
  reportProblem: (message: string) => void
}

/** The User's key bindings, and the one way to change them: save the whole file. */
export function useKeybindingEditor(): KeybindingEditor {
  const { data: view = DEFAULTS } = useQuery(keybindingsQuery)
  const { mutateAsync, isPending } = useMutation(
    saveKeybindingsOptions(useQueryClient()),
  )
  const [error, setError] = useState<string | undefined>(undefined)

  const save = useCallback(
    async (file: KeybindingsFile): Promise<boolean> => {
      setError(undefined)
      try {
        await mutateAsync(file)
        return true
      } catch (caught) {
        setError(errorMessage(caught, SAVE_FAILED))
        return false
      }
    },
    [mutateAsync],
  )

  const clearError = useCallback((): void => {
    setError(undefined)
  }, [])

  return {
    view,
    error,
    saving: isPending,
    save,
    clearError,
    reportProblem: setError,
  }
}
