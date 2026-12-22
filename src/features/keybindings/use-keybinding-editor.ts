import { getRouteApi, useRouter } from '@tanstack/react-router'
import { useCallback, useState } from 'react'

import { saveKeybindings } from '@/features/keybindings/keybinding-functions'
import type { KeybindingsFile } from '@/features/keybindings/keybindings-file'
import type { KeybindingsView } from '@/features/keybindings/keybindings-view'
import { errorMessage } from '@/lib/error-message'
import {
  useShownKeybindings,
  usePendingEditsStore,
} from '@/store/pending-edits-store'

const rootRoute = getRouteApi('__root__')
const SAVE_FAILED = 'The key bindings could not be saved.'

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

/**
 * The User's key bindings, and the one way to change them: save the whole
 * file, then read the page's data again. What is being saved shows and is in
 * force at once; a refused save puts back what the server holds (decision 10
 * of the browser preview to-do).
 */
export function useKeybindingEditor(): KeybindingEditor {
  const { keybindings } = rootRoute.useLoaderData()
  const shown = useShownKeybindings(keybindings)
  const startKeybindings = usePendingEditsStore(
    (state) => state.startKeybindings,
  )
  const endKeybindings = usePendingEditsStore((state) => state.endKeybindings)
  const router = useRouter()
  const revision = keybindings.updatedAt
  const [error, setError] = useState<string | undefined>(undefined)
  const [saving, setSaving] = useState(false)

  const save = useCallback(
    async (file: KeybindingsFile): Promise<boolean> => {
      setSaving(true)
      setError(undefined)
      startKeybindings(file)
      try {
        await saveKeybindings({ data: { revision, overrides: file } })
        await router.invalidate()
        return true
      } catch (caught) {
        setError(errorMessage(caught, SAVE_FAILED))
        // The keys may have been saved elsewhere, so the next try is made on those.
        await router.invalidate()
        return false
      } finally {
        endKeybindings(file)
        setSaving(false)
      }
    },
    [router, revision, startKeybindings, endKeybindings],
  )

  const clearError = useCallback((): void => {
    setError(undefined)
  }, [])

  return {
    view: shown,
    error,
    saving,
    save,
    clearError,
    reportProblem: setError,
  }
}
