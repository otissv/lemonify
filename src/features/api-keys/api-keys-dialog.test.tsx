import { fireEvent, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { act } from 'react'
import { beforeEach, describe, expect, it, vi } from 'vitest'

import type { ApiKeyView, MadeApiKey } from '@/features/api-keys/api-key'
import {
  cancelApiKey,
  createApiKey,
  listApiKeys,
} from '@/features/api-keys/api-keys-client'
import { ApiKeysDialog } from '@/features/api-keys/api-keys-dialog'
import { resetStores } from '@/store/reset-stores'
import { useUiStore } from '@/store/ui-store'
import { renderWithQuery } from '@/test/render-with-query'

vi.mock('@/features/api-keys/api-keys-client', () => ({
  listApiKeys: vi.fn(),
  createApiKey: vi.fn(),
  cancelApiKey: vi.fn(),
}))

const list = vi.mocked(listApiKeys)
const create = vi.mocked(createApiKey)
const cancel = vi.mocked(cancelApiKey)

const TOKEN = 'lemonify_abcdefghijklmnop'
const BACKUP: ApiKeyView = {
  id: 'k1',
  name: 'Backup script',
  access: 'read',
  start: 'lemonify_wxyz',
  createdAt: '2026-01-01T00:00:00.000Z',
  lastUsedAt: null,
}
const MADE: MadeApiKey = {
  ...BACKUP,
  id: 'k2',
  name: 'Sync',
  access: 'full',
  start: 'lemonify_abcd',
  token: TOKEN,
}

function setOpen(open: boolean): void {
  act(() => {
    useUiStore.getState().setApiKeysOpen(open)
  })
}

async function makeSync(): Promise<void> {
  await userEvent.type(await screen.findByLabelText('Name'), 'Sync')
  await userEvent.click(screen.getByRole('radio', { name: /Full access/ }))
  await userEvent.click(screen.getByRole('button', { name: 'Make key' }))
}

beforeEach(() => {
  resetStores()
  vi.resetAllMocks()
  list.mockResolvedValue([BACKUP])
})

describe('ApiKeysDialog', () => {
  it('lists the keys with what each may do and when it was used, and links to how to use the API', async () => {
    renderWithQuery(<ApiKeysDialog />)
    setOpen(true)
    const row = await screen.findByRole('listitem')
    expect(row).toHaveTextContent('Backup script')
    expect(row).toHaveTextContent('lemonify_wxyz… · Read only · Never used')
    expect(
      screen.getByRole('link', { name: 'How to use the API' }),
    ).toHaveAttribute('href', '/developers')
  })

  it('reads nothing until it is opened', () => {
    renderWithQuery(<ApiKeysDialog />)
    expect(list).not.toHaveBeenCalled()
  })

  it('makes a read only key unless told otherwise', async () => {
    create.mockResolvedValue({ ...MADE, access: 'read' })
    renderWithQuery(<ApiKeysDialog />)
    setOpen(true)
    await userEvent.type(await screen.findByLabelText('Name'), 'Sync{Enter}')
    expect(create).toHaveBeenCalledWith({ name: 'Sync', access: 'read' })
  })

  it('shows a new key once, and has forgotten it afterwards', async () => {
    create.mockResolvedValue(MADE)
    const { queryClient } = renderWithQuery(<ApiKeysDialog />)
    setOpen(true)
    await makeSync()
    expect(create).toHaveBeenCalledWith({ name: 'Sync', access: 'full' })
    expect(await screen.findByLabelText('The key Sync')).toHaveValue(TOKEN)
    expect(screen.getAllByRole('listitem')).toHaveLength(2)
    expect(
      JSON.stringify(queryClient.getQueryData(['api-keys'])),
    ).not.toContain(TOKEN)

    await userEvent.click(screen.getByRole('button', { name: 'Done' }))
    expect(screen.queryByDisplayValue(TOKEN)).not.toBeInTheDocument()
    expect(screen.getByLabelText('Name')).toHaveValue('')
    await waitFor(() => {
      const kept = queryClient.getMutationCache().getAll()
      expect(JSON.stringify(kept.map(({ state }) => state))).not.toContain(
        TOKEN,
      )
    })
  })

  it('moves to the new key, so it is read out and ready to copy', async () => {
    create.mockResolvedValue(MADE)
    renderWithQuery(<ApiKeysDialog />)
    setOpen(true)
    await makeSync()
    expect(await screen.findByLabelText('The key Sync')).toHaveFocus()
  })

  it('says the keys are being loaded, and still lists them when one is made meanwhile', async () => {
    const { token: _token, ...made } = MADE
    list
      .mockReturnValueOnce(new Promise(() => {}))
      .mockResolvedValue([made, BACKUP])
    create.mockResolvedValue(MADE)
    renderWithQuery(<ApiKeysDialog />)
    setOpen(true)
    expect(await screen.findByText('Loading your keys…')).toBeInTheDocument()
    await makeSync()
    expect(await screen.findAllByRole('listitem')).toHaveLength(2)
    expect(screen.queryByText('Loading your keys…')).not.toBeInTheDocument()
  })

  it('is not closed by accident while a new key is shown', async () => {
    create.mockResolvedValue(MADE)
    renderWithQuery(<ApiKeysDialog />)
    setOpen(true)
    await makeSync()
    await screen.findByLabelText('The key Sync')
    await userEvent.keyboard('{Escape}')
    expect(useUiStore.getState().apiKeysOpen).toBe(true)
    await userEvent.click(screen.getByRole('button', { name: 'Done' }))
    await userEvent.keyboard('{Escape}')
    expect(useUiStore.getState().apiKeysOpen).toBe(false)
  })

  it('copies the key, and says so when it could not', async () => {
    userEvent.setup()
    create.mockResolvedValue(MADE)
    renderWithQuery(<ApiKeysDialog />)
    setOpen(true)
    await makeSync()
    const copy = await screen.findByRole('button', { name: 'Copy' })
    const writeText = vi
      .spyOn(navigator.clipboard, 'writeText')
      .mockResolvedValueOnce(undefined)
      .mockRejectedValueOnce(new Error('denied'))
    fireEvent.click(copy)
    expect(await screen.findByText('Copied.')).toBeInTheDocument()
    expect(writeText).toHaveBeenCalledWith(TOKEN)
    fireEvent.click(copy)
    expect(await screen.findByText(/could not be copied/)).toBeInTheDocument()
    expect(screen.getByLabelText('The key Sync')).toHaveFocus()
  })

  it('says why a key was refused and keeps what was typed', async () => {
    create.mockRejectedValue(new Error('You have 20 keys.'))
    renderWithQuery(<ApiKeysDialog />)
    setOpen(true)
    await makeSync()
    expect(await screen.findByRole('alert')).toHaveTextContent(
      'You have 20 keys.',
    )
    expect(screen.getByLabelText('Name')).toHaveValue('Sync')
  })

  it('cancels a key after asking', async () => {
    cancel.mockResolvedValue(undefined)
    renderWithQuery(<ApiKeysDialog />)
    setOpen(true)
    const ask = await screen.findByRole('button', {
      name: 'Cancel the key Backup script',
    })
    await userEvent.click(ask)
    await userEvent.click(screen.getByRole('button', { name: 'Keep it' }))
    expect(cancel).not.toHaveBeenCalled()

    await userEvent.click(ask)
    const question = screen.getByRole('alertdialog')
    await userEvent.click(
      within(question).getByRole('button', { name: 'Cancel key' }),
    )
    expect(cancel).toHaveBeenCalledWith('k1')
    expect(await screen.findByText('You have no keys.')).toBeInTheDocument()
  })

  it('puts a key back that could not be cancelled, and says why', async () => {
    cancel.mockRejectedValue(new Error('The server is busy.'))
    renderWithQuery(<ApiKeysDialog />)
    setOpen(true)
    await userEvent.click(
      await screen.findByRole('button', {
        name: 'Cancel the key Backup script',
      }),
    )
    await userEvent.click(
      within(screen.getByRole('alertdialog')).getByRole('button', {
        name: 'Cancel key',
      }),
    )
    expect(await screen.findByRole('alert')).toHaveTextContent(
      'The server is busy.',
    )
    expect(await screen.findByRole('listitem')).toHaveTextContent(
      'Backup script',
    )
  })

  it('says when the keys could not be loaded', async () => {
    list.mockRejectedValue(new Error('down'))
    renderWithQuery(<ApiKeysDialog />)
    setOpen(true)
    expect(await screen.findByRole('alert')).toHaveTextContent('down')
  })
})
