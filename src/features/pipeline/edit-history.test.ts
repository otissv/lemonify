import { describe, expect, it } from 'vitest'

import {
  EditHistoryStep,
  HISTORY_WINDOW,
  editHistoryOf,
  historyRange,
  recordedIn,
  redoIn,
  undoIn,
} from '@/features/pipeline/edit-history'
import type { EditHistory } from '@/features/pipeline/edit-history'
import { MAX_HISTORY_ENTRIES } from '@/features/pipeline/document-change'

type Patch = { forward: string; inverse: string }

function patch(name: string): Patch {
  return { forward: `do ${name}`, inverse: `undo ${name}` }
}

function history(
  undo: Patch[],
  redo: Patch[] = [],
  beyond: Partial<Pick<EditHistory<Patch>, 'undoBeyond' | 'redoBeyond'>> = {},
): EditHistory<Patch> {
  return { undo, redo, undoBeyond: false, redoBeyond: false, ...beyond }
}

describe('the Edit history entries sent with a document or workflow', () => {
  it('covers the window either side of the cursor and one more, to know whether there are more', () => {
    expect(historyRange(30)).toEqual({
      from: 30 - HISTORY_WINDOW - 1,
      to: 30 + HISTORY_WINDOW + 1,
    })
  })

  it('splits the entries at the cursor, nearest first, keeping the window and saying whether more lie beyond', () => {
    const cursor = 2
    const entries = [0, 1, 2, 3].map((position) => ({
      position,
      patch: patch(String(position)),
    }))

    expect(editHistoryOf(entries, cursor)).toEqual(
      history([patch('1'), patch('0')], [patch('2'), patch('3')]),
    )
  })

  it('keeps no more than the window each side', () => {
    const cursor = HISTORY_WINDOW + 1
    const { from, to } = historyRange(cursor)
    const entries = []
    for (let position = Math.max(from, 0); position < to; position += 1) {
      entries.push({ position, patch: patch(String(position)) })
    }

    const made = editHistoryOf(entries, cursor)

    expect(made.undo).toHaveLength(HISTORY_WINDOW)
    expect(made.undo[0]).toEqual(patch(String(cursor - 1)))
    expect(made.undoBeyond).toBe(true)
    expect(made.redo).toHaveLength(HISTORY_WINDOW)
    expect(made.redo[0]).toEqual(patch(String(cursor)))
    expect(made.redoBeyond).toBe(true)
  })
})

describe('the Edit history as the editor moves through it before the server answers', () => {
  it('records a change nearest the cursor and drops what could be redone', () => {
    expect(
      recordedIn(
        history([patch('a')], [patch('b')], { redoBeyond: true }),
        patch('c'),
      ),
    ).toEqual(history([patch('c'), patch('a')]))
  })

  it('keeps no more entries than the server does', () => {
    const full = history(
      Array.from({ length: MAX_HISTORY_ENTRIES }, (_, index) =>
        patch(String(index)),
      ),
      [],
      { undoBeyond: true },
    )

    const recorded = recordedIn(full, patch('new'))

    expect(recorded.undo).toHaveLength(MAX_HISTORY_ENTRIES)
    expect(recorded.undo[0]).toEqual(patch('new'))
    expect(recorded.undoBeyond).toBe(false)
  })

  it('undoes the nearest entry with its inverse, which can then be redone', () => {
    expect(undoIn(history([patch('a'), patch('b')], [patch('c')]))).toEqual({
      kind: EditHistoryStep.Known,
      change: 'undo a',
      history: history([patch('b')], [patch('a'), patch('c')]),
    })
  })

  it('redoes the next entry with its forward change, which can then be undone', () => {
    expect(redoIn(history([patch('a')], [patch('b'), patch('c')]))).toEqual({
      kind: EditHistoryStep.Known,
      change: 'do b',
      history: history([patch('b'), patch('a')], [patch('c')]),
    })
  })

  it('has nothing to undo or redo once both sides are empty', () => {
    expect(undoIn(history([]))).toEqual({ kind: EditHistoryStep.None })
    expect(redoIn(history([]))).toEqual({ kind: EditHistoryStep.None })
  })

  it('does not know what an entry beyond the window does', () => {
    expect(undoIn(history([], [], { undoBeyond: true }))).toEqual({
      kind: EditHistoryStep.Unknown,
    })
    expect(redoIn(history([], [], { redoBeyond: true }))).toEqual({
      kind: EditHistoryStep.Unknown,
    })
  })
})
