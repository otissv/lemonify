import { createContext, useContext } from 'react'

import type { Mask } from '@/features/masks/mask'

interface MaskEditing {
  mask: Mask
  /** Sends the whole mask as one change. */
  onChange: (mask: Mask) => void
}

const MaskEditingContext = createContext<MaskEditing | null>(null)

class MaskEditingContextError extends Error {
  constructor(part: string) {
    super(`${part} must be inside MaskOptions`)
    this.name = 'MaskEditingContextError'
  }
}

/** Gives the parts of a mask's options the mask they edit and where its changes go. */
export function MaskEditingProvider({
  mask,
  onChange,
  children,
}: MaskEditing & { children: React.ReactNode }): React.JSX.Element {
  return (
    <MaskEditingContext value={{ mask, onChange }}>
      {children}
    </MaskEditingContext>
  )
}

/** The mask being edited, for a part placed anywhere inside MaskOptions. */
export function useMaskEditing(part: string): MaskEditing {
  const editing = useContext(MaskEditingContext)
  if (editing === null) throw new MaskEditingContextError(part)
  return editing
}
