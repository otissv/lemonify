import { describe, expect, it } from 'vitest'

import {
  closeInTrail,
  lastVisitOfKind,
  previousVisit,
  visitInTrail,
} from '@/features/documents/visit-trail'
import type { VisitedItem } from '@/features/documents/visit-trail'

const [A, B, C] = ['a', 'b', 'c'].map(
  (id): VisitedItem => ({ id, kind: 'document' }),
) as [VisitedItem, VisitedItem, VisitedItem]
const FLOW: VisitedItem = { id: 'w', kind: 'workflow' }

describe('visitInTrail', () => {
  it('puts the visited page last', () => {
    expect(visitInTrail([A, B], C)).toEqual([A, B, C])
  })

  it('moves a page already in the trail to the end, once', () => {
    expect(visitInTrail([A, B, C], A)).toEqual([B, C, A])
  })

  it('keeps the same trail when the page is already last', () => {
    const trail = [A, B, C]
    expect(visitInTrail(trail, C)).toBe(trail)
  })
})

describe('closeInTrail', () => {
  it('takes the page out, and leaves the trail alone when it is not in it', () => {
    expect(closeInTrail([A, B, C], 'b')).toEqual([A, C])
    expect(closeInTrail([A], 'z')).toEqual([A])
  })
})

describe('lastVisitOfKind', () => {
  it('is the most recent page of that kind', () => {
    expect(lastVisitOfKind([A, FLOW, B], 'document')).toEqual(B)
    expect(lastVisitOfKind([A, FLOW, B], 'workflow')).toEqual(FLOW)
    expect(lastVisitOfKind([A], 'workflow')).toBeUndefined()
  })
})

describe('previousVisit', () => {
  it('is the page opened just before the one being closed, of either kind', () => {
    expect(previousVisit([A, B, C], 'c')).toEqual(B)
    expect(previousVisit([FLOW, C], 'c')).toEqual(FLOW)
  })

  it('is undefined when nothing else was open', () => {
    expect(previousVisit([C], 'c')).toBeUndefined()
    expect(previousVisit([], 'c')).toBeUndefined()
  })
})
