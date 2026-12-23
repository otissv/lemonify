import { z } from 'zod'

import { MAX_HISTORY_ENTRIES } from '@/features/pipeline/document-change'

/**
 * How many Edit history entries each side of the cursor are sent with a
 * document or workflow, so the editor can show an undo or redo at once
 * (decision 10 of the browser preview to-do) without sending the whole history
 * with every change.
 */
export const HISTORY_WINDOW = 20

/**
 * The Edit history entries either side of the cursor, each a change and the
 * change that undoes it, nearest the cursor first: `undo` holds the ones an
 * undo takes back, `redo` the ones a redo makes again. A `beyond` flag says
 * there are more entries on that side than were sent.
 */
export type EditHistory<Patch> = {
  undo: ReadonlyArray<Patch>
  redo: ReadonlyArray<Patch>
  undoBeyond: boolean
  redoBeyond: boolean
}

export function editHistorySchema<TPatch extends z.ZodType>(patch: TPatch) {
  return z.object({
    undo: z.array(patch).readonly(),
    redo: z.array(patch).readonly(),
    undoBeyond: z.boolean(),
    redoBeyond: z.boolean(),
  })
}

export const EMPTY_EDIT_HISTORY: EditHistory<never> = {
  undo: [],
  redo: [],
  undoBeyond: false,
  redoBeyond: false,
}

/** The positions to read for the window around `cursor`: one more each side than is sent, to know whether there are more. */
export function historyRange(cursor: number): { from: number; to: number } {
  return { from: cursor - HISTORY_WINDOW - 1, to: cursor + HISTORY_WINDOW + 1 }
}

/** The window around `cursor` from the entries `historyRange` read, in order of position. */
export function editHistoryOf<Patch>(
  entries: ReadonlyArray<{ position: number; patch: Patch }>,
  cursor: number,
): EditHistory<Patch> {
  const below: Patch[] = []
  const above: Patch[] = []
  for (const { position, patch } of entries) {
    if (position < cursor) below.unshift(patch)
    else above.push(patch)
  }
  return {
    undo: below.slice(0, HISTORY_WINDOW),
    redo: above.slice(0, HISTORY_WINDOW),
    undoBeyond: below.length > HISTORY_WINDOW,
    redoBeyond: above.length > HISTORY_WINDOW,
  }
}

/** The history after a change recorded `patch`: it is the nearest to undo, nothing can be redone, and the oldest beyond what the server keeps is dropped. */
export function recordedIn<Patch>(
  history: EditHistory<Patch>,
  patch: Patch,
): EditHistory<Patch> {
  const undo = [patch, ...history.undo]
  const full = undo.length >= MAX_HISTORY_ENTRIES
  return {
    undo: undo.slice(0, MAX_HISTORY_ENTRIES),
    redo: [],
    undoBeyond: history.undoBeyond && !full,
    redoBeyond: false,
  }
}

export enum EditHistoryStep {
  /** The change the step makes and the history after it. */
  Known = 'known',
  /** Nothing to undo or redo. */
  None = 'none',
  /** The entry lies beyond the window; only the server knows what it does. */
  Unknown = 'unknown',
}

/** An Edit history entry: a change and the change that undoes it. */
export type HistoryEntryPatch = { forward: unknown; inverse: unknown }

export type EditHistoryMove<Patch extends HistoryEntryPatch> =
  | {
      kind: EditHistoryStep.Known
      change: Patch['forward'] | Patch['inverse']
      history: EditHistory<Patch>
    }
  | { kind: EditHistoryStep.None }
  | { kind: EditHistoryStep.Unknown }

/** What an undo does: the inverse of the nearest entry, which then can be redone. */
export function undoIn<Patch extends HistoryEntryPatch>(
  history: EditHistory<Patch>,
): EditHistoryMove<Patch> {
  const [entry, ...rest] = history.undo
  if (entry === undefined) {
    return history.undoBeyond
      ? { kind: EditHistoryStep.Unknown }
      : { kind: EditHistoryStep.None }
  }
  return {
    kind: EditHistoryStep.Known,
    change: entry.inverse,
    history: { ...history, undo: rest, redo: [entry, ...history.redo] },
  }
}

/** What a redo does: the forward change of the next entry, which then can be undone. */
export function redoIn<Patch extends HistoryEntryPatch>(
  history: EditHistory<Patch>,
): EditHistoryMove<Patch> {
  const [entry, ...rest] = history.redo
  if (entry === undefined) {
    return history.redoBeyond
      ? { kind: EditHistoryStep.Unknown }
      : { kind: EditHistoryStep.None }
  }
  return {
    kind: EditHistoryStep.Known,
    change: entry.forward,
    history: { ...history, undo: [entry, ...history.undo], redo: rest },
  }
}

/** Whether there is anything to undo, known or beyond the window. */
export function canUndoIn<Patch>(history: EditHistory<Patch>): boolean {
  return history.undo.length > 0 || history.undoBeyond
}

/** Whether there is anything to redo, known or beyond the window. */
export function canRedoIn<Patch>(history: EditHistory<Patch>): boolean {
  return history.redo.length > 0 || history.redoBeyond
}
