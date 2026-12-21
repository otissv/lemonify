import { useEffect } from 'react'
import { useRouterState } from '@tanstack/react-router'
import { z } from 'zod'

import { useUiStore } from '@/store/ui-store'

const DEBUG_PARAM = 'debug'

const DebugParamSchema = z
  .enum(['true', 'false'])
  .transform((value) => value === 'true')

/**
 * What the page address says about debugging: true for `debug=true`, false
 * for `debug=false`, and undefined when it says nothing or something else,
 * which leaves debugging as it is.
 */
export function debugFromSearch(search: string): boolean | undefined {
  const value = new URLSearchParams(search).get(DEBUG_PARAM)
  const parsed = DebugParamSchema.safeParse(value)
  return parsed.success ? parsed.data : undefined
}

/**
 * Turns debugging on or off when the address says `debug=true` or
 * `debug=false`; the choice is kept in this browser with the other
 * preferences. Waits for `preferencesRead`, since the preferences read back
 * from the browser would otherwise replace what the address set.
 */
export function useDebugFromAddress(preferencesRead: boolean): void {
  const search = useRouterState({ select: (state) => state.location.searchStr })
  const setDebug = useUiStore((state) => state.setDebug)

  useEffect(() => {
    if (!preferencesRead) return
    const debug = debugFromSearch(search)
    if (debug !== undefined) setDebug(debug)
  }, [preferencesRead, search, setDebug])
}
