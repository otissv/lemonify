import { describe, expect, it } from 'vitest'

import { documentAfterDelete } from '@/features/app/document-after-delete'

const LIST = [{ id: 'a' }, { id: 'b' }, { id: 'c' }]

describe('documentAfterDelete', () => {
  it('is the next document in the list', () => {
    expect(documentAfterDelete(LIST, 'b')).toBe('c')
    expect(documentAfterDelete(LIST, 'a')).toBe('b')
  })

  it('is the one before when the deleted one was last', () => {
    expect(documentAfterDelete(LIST, 'c')).toBe('b')
  })

  it('is undefined when no other document is left', () => {
    expect(documentAfterDelete([{ id: 'a' }], 'a')).toBeUndefined()
  })

  it('is the first document when the deleted one has already left the list', () => {
    expect(documentAfterDelete(LIST, 'z')).toBe('a')
  })

  it('is undefined when the list is empty', () => {
    expect(documentAfterDelete([], 'a')).toBeUndefined()
  })
})
