import { describe, expect, it, vi } from 'vitest'

import { lastVisitTarget } from '@/features/app/visit-target'

const TRAIL = [
  { id: 'd1', kind: 'document' as const },
  { id: 'w1', kind: 'workflow' as const },
]

describe('lastVisitTarget', () => {
  it('is the last visit of that kind, without asking for the newest', async () => {
    const newest = vi.fn()
    expect(await lastVisitTarget('workflow', TRAIL, newest)).toEqual(TRAIL[1])
    expect(await lastVisitTarget('document', TRAIL, newest)).toEqual(TRAIL[0])
    expect(newest).not.toHaveBeenCalled()
  })

  it('is the newest item when nothing of that kind was visited', async () => {
    expect(await lastVisitTarget('document', [], async () => 'd-new')).toEqual({
      kind: 'document',
      id: 'd-new',
    })
  })

  it('is nowhere when there is nothing to open', async () => {
    expect(
      await lastVisitTarget('workflow', [], async () => undefined),
    ).toBeUndefined()
  })
})
