import { describe, expect, it } from 'vitest'

import { lastVisitTarget } from '@/features/app/visit-target'

const DOCS = [
  { id: 'd-old', updatedAt: '2026-01-01T00:00:00.000Z' },
  { id: 'd-new', updatedAt: '2026-01-02T00:00:00.000Z' },
]
const WORKFLOWS = [{ id: 'w1', updatedAt: '2026-01-01T00:00:00.000Z' }]

describe('lastVisitTarget', () => {
  it('prefers the last visit of that kind', () => {
    expect(
      lastVisitTarget('workflow', ['d-new', 'w1'], DOCS, WORKFLOWS),
    ).toEqual({ kind: 'workflow', id: 'w1' })
    expect(
      lastVisitTarget('document', ['w1', 'd-old'], DOCS, WORKFLOWS),
    ).toEqual({ kind: 'document', id: 'd-old' })
  })

  it('opens the newest item when nothing of that kind was visited', () => {
    expect(lastVisitTarget('document', ['w1'], DOCS, WORKFLOWS)).toEqual({
      kind: 'document',
      id: 'd-new',
    })
  })

  it('goes home when there is nothing to open', () => {
    expect(lastVisitTarget('workflow', [], DOCS, [])).toEqual({
      kind: 'home',
    })
  })
})
