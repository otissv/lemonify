import { createContext, use } from 'react'

import type { Rgba } from '@/features/colour/colour-value'

/** A colour control as its parts share it: the colour, how to change it, and how to clear it when it may be cleared. */
export interface ColourControlState {
  colour: Rgba | undefined
  setColour: (colour: Rgba) => void
  /** Undefined when the colour may not be cleared. */
  clear: (() => void) | undefined
}

export const ColourControlContext = createContext<
  ColourControlState | undefined
>(undefined)

export function useColourControl(): ColourControlState {
  const state = use(ColourControlContext)
  if (state === undefined)
    throw new Error('A colour control part must be inside ColourRoot.')
  return state
}

/** The colour a swatch's picker was opened on, shown beside the new one. */
export const OpenedColourContext = createContext<Rgba | undefined>(undefined)
