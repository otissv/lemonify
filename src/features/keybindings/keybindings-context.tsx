import { useQuery } from '@tanstack/react-query'
import { createContext, useContext } from 'react'

import type { EffectiveBindings } from '@/features/keybindings/keybindings-file'
import { keybindingsQuery } from '@/features/keybindings/keybindings-queries'
import { defaultKeybindingsView } from '@/features/keybindings/keybindings-view'

const DEFAULTS = defaultKeybindingsView()

const KeybindingsContext = createContext<EffectiveBindings>(DEFAULTS.effective)

/** Gives everything below it the keys in force for the signed-in User. Outside it, and until they are read, the defaults apply, so a control drawn on its own still shows a key. */
export function KeybindingsProvider({
  children,
}: {
  children: React.ReactNode
}): React.JSX.Element {
  const { data = DEFAULTS } = useQuery(keybindingsQuery)
  return (
    <KeybindingsContext.Provider value={data.effective}>
      {children}
    </KeybindingsContext.Provider>
  )
}

export function useEffectiveBindings(): EffectiveBindings {
  return useContext(KeybindingsContext)
}
