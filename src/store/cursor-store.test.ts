import { beforeEach, describe, expect, it } from 'vitest'

import { useCursorStore } from '@/store/cursor-store'
import { resetStores } from '@/store/reset-stores'

beforeEach(() => {
  resetStores()
})

describe('the cursor store (agent painting decision 2)', () => {
  it('holds where the pointer is on the picture of a document, as a share of it', () => {
    useCursorStore.getState().moveTo('doc', { x: 0.25, y: 0.5 })

    expect(useCursorStore.getState().cursor).toEqual({
      of: 'doc',
      share: { x: 0.25, y: 0.5 },
    })
  })

  it('forgets the pointer when it leaves that picture', () => {
    useCursorStore.getState().moveTo('doc', { x: 0.25, y: 0.5 })

    useCursorStore.getState().leave('doc')

    expect(useCursorStore.getState().cursor).toBeUndefined()
  })

  it('keeps the pointer when another picture says it was left', () => {
    useCursorStore.getState().moveTo('doc', { x: 0.25, y: 0.5 })

    useCursorStore.getState().leave('other')

    expect(useCursorStore.getState().cursor?.of).toBe('doc')
  })

  it('starts with no pointer and is emptied with the other stores', () => {
    useCursorStore.getState().moveTo('doc', { x: 0.1, y: 0.1 })

    resetStores()

    expect(useCursorStore.getState().cursor).toBeUndefined()
  })
})
