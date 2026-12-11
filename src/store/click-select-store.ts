import { create } from 'zustand'

import type { ClickBox, ClickPoint } from '@/features/ai/click-prompt'
import type { SelectionGreys } from '@/features/ai/click-select-run'

/** One thing the person did on the canvas: a click, or a box dragged, which replaces any box before it. */
export type ClickMark = { id: string } & (
  | { kind: 'point'; point: ClickPoint }
  | { kind: 'box'; box: ClickBox }
)

/** Click to select open on a document: the step whose mask it joins, the pixel layer clicked on, the marks in the layer's coordinates in the order made, and what they select so far. */
export interface ClickSelectSession {
  stepId: string
  fromId: string
  marks: ReadonlyArray<ClickMark>
  selection: SelectionGreys | undefined
}

/** The points and the last box the marks make, as the core takes them. */
export function marksPrompt(marks: ReadonlyArray<ClickMark>): {
  points: ClickPoint[]
  box: ClickBox | undefined
} {
  const points: ClickPoint[] = []
  let box: ClickBox | undefined
  for (const mark of marks) {
    if (mark.kind === 'point') points.push(mark.point)
    else box = mark.box
  }
  return { points, box }
}

interface ClickSelectData {
  sessions: Readonly<Record<string, ClickSelectSession | undefined>>
}

interface ClickSelectActions {
  start: (documentId: string, stepId: string, fromId: string) => void
  stop: (documentId: string) => void
  addPoint: (documentId: string, point: ClickPoint) => void
  setBox: (documentId: string, box: ClickBox) => void
  /** Takes back the last mark. */
  undo: (documentId: string) => void
  clear: (documentId: string) => void
  showSelection: (
    documentId: string,
    selection: SelectionGreys | undefined,
  ) => void
}

export type ClickSelectState = ClickSelectData & ClickSelectActions

export const INITIAL_CLICK_SELECT_STATE: Readonly<ClickSelectData> = {
  sessions: {},
}

/**
 * The clicks of Click to select (AI tools decision 15), shared by its
 * options in the sidebar and its controls on the canvas, per document. They
 * are about the screen only until Apply sends them to the core, so they are
 * never saved; what they select is forgotten whenever they change.
 */
export const useClickSelectStore = create<ClickSelectState>()((set) => {
  function change(
    documentId: string,
    update: (session: ClickSelectSession) => Partial<ClickSelectSession>,
  ): void {
    set(({ sessions }) => {
      const session = sessions[documentId]
      if (session === undefined) return {}
      return {
        sessions: {
          ...sessions,
          [documentId]: { ...session, ...update(session) },
        },
      }
    })
  }

  return {
    ...INITIAL_CLICK_SELECT_STATE,
    start: (documentId, stepId, fromId) => {
      set(({ sessions }) => ({
        sessions: {
          ...sessions,
          [documentId]: { stepId, fromId, marks: [], selection: undefined },
        },
      }))
    },
    stop: (documentId) => {
      set(({ sessions }) => ({
        sessions: { ...sessions, [documentId]: undefined },
      }))
    },
    addPoint: (documentId, point) => {
      change(documentId, ({ marks }) => ({
        marks: [...marks, { id: crypto.randomUUID(), kind: 'point', point }],
        selection: undefined,
      }))
    },
    setBox: (documentId, box) => {
      change(documentId, ({ marks }) => ({
        marks: [...marks, { id: crypto.randomUUID(), kind: 'box', box }],
        selection: undefined,
      }))
    },
    undo: (documentId) => {
      change(documentId, ({ marks }) => ({
        marks: marks.slice(0, -1),
        selection: undefined,
      }))
    },
    clear: (documentId) => {
      change(documentId, () => ({ marks: [], selection: undefined }))
    },
    showSelection: (documentId, selection) => {
      change(documentId, () => ({ selection }))
    },
  }
})
