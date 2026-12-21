import { create } from 'zustand'

import type { Vector } from '@/features/painting/layer-space'

/** Where the pointer is on the picture of a document, as a share of the picture across and down. */
export interface CursorOnPicture {
  of: string
  share: Vector
}

interface CursorData {
  cursor: CursorOnPicture | undefined
}

interface CursorActions {
  moveTo: (of: string, share: Vector) => void
  /** Says the pointer left the picture of `of`. */
  leave: (of: string) => void
}

export type CursorState = CursorData & CursorActions

export const INITIAL_CURSOR_STATE: Readonly<CursorData> = { cursor: undefined }

/**
 * The pointer on the picture (decision 2 of the agent painting to-do), told
 * by the canvas and tied to no control that shows it. It is kept as a share
 * of the picture, which zoom and pan do not change; whatever needs a point
 * of the canvas or of a layer works it out from this through the core, as
 * `useCursorCoordinates` does. It is about the screen only, so it is never
 * saved or sent.
 */
export const useCursorStore = create<CursorState>()((set) => ({
  ...INITIAL_CURSOR_STATE,
  moveTo: (of, share) => {
    set({ cursor: { of, share } })
  },
  leave: (of) => {
    set(({ cursor }) => (cursor?.of === of ? { cursor: undefined } : {}))
  },
}))
