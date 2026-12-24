import { screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { act } from 'react'
import { beforeEach, describe, expect, it, vi } from 'vitest'

import { ActivityAction, Through } from '@/features/activity/activity'
import type { ActivityView } from '@/features/activity/activity'
import { listActivity } from '@/features/activity/activity-client'
import { ActivityDialog } from '@/features/activity/activity-dialog'
import { resetStores } from '@/store/reset-stores'
import { useUiStore } from '@/store/ui-store'
import { renderWithQuery } from '@/test/render-with-query'

vi.mock('@/features/activity/activity-client', () => ({
  listActivity: vi.fn(),
}))

const list = vi.mocked(listActivity)

const SIGNED_IN: ActivityView = {
  id: 'a1',
  at: '2026-01-01T00:00:00.000Z',
  event: { action: ActivityAction.SignedIn },
  through: Through.Website,
  by: null,
  requestId: 'r1',
}
const DELETED: ActivityView = {
  ...SIGNED_IN,
  id: 'a2',
  event: {
    action: ActivityAction.Deleted,
    kind: 'image',
    count: 12,
    ids: ['i1'],
  },
  through: Through.ApiKey,
  by: { id: 'k1', name: 'Cleaner' },
}

function open(): void {
  renderWithQuery(<ActivityDialog />)
  act(() => {
    useUiStore.getState().setActivityOpen(true)
  })
}

beforeEach(() => {
  resetStores()
  vi.resetAllMocks()
  list.mockResolvedValue({
    items: [DELETED, SIGNED_IN],
    next: null,
    previous: null,
  })
})

describe('ActivityDialog', () => {
  it('says what was done, when and through what', async () => {
    open()
    const [deleted, signedIn] = await screen.findAllByRole('listitem')
    expect(deleted).toHaveTextContent('Deleted 12 images')
    expect(deleted).toHaveTextContent('1 Jan 2026, with the API key Cleaner')
    expect(signedIn).toHaveTextContent('Signed in')
    expect(signedIn).toHaveTextContent('on the website')
  })

  it('reads nothing until it is opened', () => {
    renderWithQuery(<ActivityDialog />)
    expect(list).not.toHaveBeenCalled()
  })

  it('goes to the page after', async () => {
    list
      .mockResolvedValueOnce({ items: [DELETED], next: 'c1', previous: null })
      .mockResolvedValueOnce({ items: [SIGNED_IN], next: null, previous: 'c0' })
    open()
    await userEvent.click(await screen.findByRole('button', { name: 'Next' }))
    expect(await screen.findByText('Signed in')).toBeInTheDocument()
    expect(list).toHaveBeenLastCalledWith(
      expect.objectContaining({ after: 'c1' }),
      expect.anything(),
    )
  })

  it('says when there is nothing', async () => {
    list.mockResolvedValue({ items: [], next: null, previous: null })
    open()
    expect(await screen.findByText('Nothing yet.')).toBeInTheDocument()
  })

  it('says when it could not be loaded', async () => {
    list.mockRejectedValue(new Error('down'))
    open()
    expect(await screen.findByRole('alert')).toHaveTextContent('down')
  })
})
