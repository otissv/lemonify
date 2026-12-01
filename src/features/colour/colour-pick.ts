import { create } from 'zustand'

import type { Rgba } from '@/features/colour/colour-value'

/**
 * A colour being picked from the picture with an eyedropper. Any colour
 * control's eyedropper can ask; the picture on screen takes the next click
 * and hands the colour shown to the eyedropper that asked. Not saved.
 */
interface ColourPickData {
  /** The eyedropper waiting for a colour, by id; undefined when none is. */
  owner: string | undefined
  /** What to do with the colour picked, for the eyedropper that asked. */
  onPicked: ((colour: Rgba) => void) | undefined
  /** How many pictures on screen can be picked from. */
  surfaces: number
}

interface ColourPickState extends ColourPickData {
  /** Waits for a colour for the eyedropper `owner`, taking over from any other. */
  start: (owner: string, onPicked: (colour: Rgba) => void) => void
  /** Hands the colour picked to the eyedropper waiting, and stops waiting. */
  finish: (colour: Rgba) => void
  /** Stops waiting: for anyone when no owner is given, else only for that eyedropper. */
  cancel: (owner?: string) => void
  /** Says a picture to pick from is on screen; the function returned says it has gone. */
  addSurface: () => () => void
  reset: () => void
}

export const INITIAL_COLOUR_PICK_STATE: ColourPickData = {
  owner: undefined,
  onPicked: undefined,
  surfaces: 0,
}

const IDLE = { owner: undefined, onPicked: undefined }

export const useColourPickStore = create<ColourPickState>()((set, get) => ({
  ...INITIAL_COLOUR_PICK_STATE,
  start: (owner, onPicked) => {
    set({ owner, onPicked })
  },
  finish: (colour) => {
    const { onPicked } = get()
    if (onPicked === undefined) return
    set(IDLE)
    onPicked(colour)
  },
  cancel: (owner) => {
    if (owner !== undefined && get().owner !== owner) return
    set(IDLE)
  },
  addSurface: () => {
    set(({ surfaces }) => ({ surfaces: surfaces + 1 }))
    let present = true
    return () => {
      if (!present) return
      present = false
      set(({ surfaces }) =>
        surfaces <= 1 ? { ...IDLE, surfaces: 0 } : { surfaces: surfaces - 1 },
      )
    }
  },
  reset: () => {
    set(INITIAL_COLOUR_PICK_STATE)
  },
}))
