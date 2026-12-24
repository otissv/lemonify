// @vitest-environment node
import { describe, expect, it } from 'vitest'

import { InvalidChangeError } from '@/features/pipeline/document-change'
import type { HistoryPatch } from '@/features/pipeline/document-change'
import { createSharpStep } from '@/features/pipeline/pipeline'

import { ValidationError } from '../errors.ts'
import {
  EditStep,
  checkedChange,
  historyView,
  steppedThrough,
} from './edit-steps.ts'

const step = createSharpStep('negate')
const PATCH: HistoryPatch = {
  forward: { type: 'add-step', step, index: 0 },
  inverse: { type: 'remove-step', stepId: step.id },
}

/** An Edit history of one entry, at position 0. */
const findEntry = async (position: number) =>
  position === 0 ? { patch: PATCH } : null
const listEntries = async (from: number, to: number) =>
  from <= 0 && to > 0 ? [{ position: 0, patch: PATCH }] : []

describe('stepping through an Edit history', () => {
  it('undoes the entry below the cursor and redoes the one at it', async () => {
    expect(await steppedThrough(EditStep.Undo, 1, findEntry)).toEqual({
      change: PATCH.inverse,
      cursor: 0,
    })
    expect(await steppedThrough(EditStep.Redo, 0, findEntry)).toEqual({
      change: PATCH.forward,
      cursor: 1,
    })
  })

  it('refuses when there is nothing to undo or redo', async () => {
    await expect(
      steppedThrough(EditStep.Undo, 0, findEntry),
    ).rejects.toMatchObject({ code: 'nothing_to_undo' })
    await expect(
      steppedThrough(EditStep.Redo, 1, findEntry),
    ).rejects.toMatchObject({ code: 'nothing_to_redo' })
  })

  it('says what can be undone and redone at the cursor', async () => {
    expect(await historyView(1, listEntries)).toMatchObject({
      canUndo: true,
      canRedo: false,
      history: { undo: [PATCH], redo: [] },
    })
    expect(await historyView(0, listEntries)).toMatchObject({
      canUndo: false,
      canRedo: true,
    })
  })
})

describe('checkedChange', () => {
  it('reports a change that is not valid as the person’s mistake, and nothing else', () => {
    expect(checkedChange(() => 1)).toBe(1)
    expect(() =>
      checkedChange(() => {
        throw new InvalidChangeError('No such step.')
      }),
    ).toThrow(ValidationError)
    const broken = new Error('broken')
    expect(() =>
      checkedChange(() => {
        throw broken
      }),
    ).toThrow(broken)
  })
})
