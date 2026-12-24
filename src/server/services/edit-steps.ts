import { InvalidChangeError } from '@/features/pipeline/document-change'
import {
  canRedoIn,
  canUndoIn,
  editHistoryOf,
  historyRange,
} from '@/features/pipeline/edit-history'
import type {
  EditHistory,
  HistoryEntryPatch,
} from '@/features/pipeline/edit-history'

import { ValidationError } from '../errors.ts'

const NOTHING_TO_UNDO = 'There is nothing to undo.'
const NOTHING_TO_REDO = 'There is nothing to redo.'

export enum EditStep {
  Undo = 'undo',
  Redo = 'redo',
}

/** Makes a change, reporting one that is not valid as asked as the person's mistake. */
export function checkedChange<T>(make: () => T): T {
  try {
    return make()
  } catch (error) {
    if (!(error instanceof InvalidChangeError)) throw error
    throw new ValidationError(error.message, { cause: error })
  }
}

/**
 * The change an undo or redo makes, and where the cursor goes: undo makes the
 * inverse of the entry below the cursor, redo the forward change of the entry
 * at it. Refused when there is no such entry.
 */
export async function steppedThrough<TPatch extends HistoryEntryPatch>(
  step: EditStep,
  cursor: number,
  findEntry: (position: number) => Promise<{ patch: TPatch } | null>,
): Promise<{ change: TPatch['forward'] | TPatch['inverse']; cursor: number }> {
  if (step === EditStep.Undo) {
    const entry = await findEntry(cursor - 1)
    if (entry === null) {
      throw new ValidationError(NOTHING_TO_UNDO, { code: 'nothing_to_undo' })
    }
    return { change: entry.patch.inverse, cursor: cursor - 1 }
  }
  const entry = await findEntry(cursor)
  if (entry === null) {
    throw new ValidationError(NOTHING_TO_REDO, { code: 'nothing_to_redo' })
  }
  return { change: entry.patch.forward, cursor: cursor + 1 }
}

/** What is sent of an Edit history with the thing it belongs to: the entries either side of the cursor, and whether there is anything to undo or redo. */
export async function historyView<TPatch>(
  cursor: number,
  listEntries: (
    from: number,
    to: number,
  ) => Promise<ReadonlyArray<{ position: number; patch: TPatch }>>,
): Promise<{
  canUndo: boolean
  canRedo: boolean
  history: EditHistory<TPatch>
}> {
  const { from, to } = historyRange(cursor)
  const history = editHistoryOf(await listEntries(from, to), cursor)
  return { canUndo: canUndoIn(history), canRedo: canRedoIn(history), history }
}
