import { fireEvent, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import { listDocuments } from '@/features/documents/documents-client'
import {
  getKeybindings,
  saveKeybindings,
} from '@/features/keybindings/keybindings-client'
import {
  defaultKeybindingsView,
  keybindingsView,
} from '@/features/keybindings/keybindings-view'
import { keybindingsFileSchema } from '@/features/keybindings/keybindings-file'
import type { KeybindingsFile } from '@/features/keybindings/keybindings-file'
import { listSources } from '@/features/sources/source-functions'
import { INITIAL_LIBRARY_STATE, useLibraryStore } from '@/store/library-store'
import { listWorkflows } from '@/features/workflows/workflows-client'
import { useUiStore } from '@/store/ui-store'
import { documentPage } from '@/test/document-fixtures'
import { renderApp } from '@/test/render-app'
import { resetStores } from '@/store/reset-stores'
import { workflowPage } from '@/test/workflow-fixtures'

vi.mock('@/features/auth/auth-client', () => ({ signOut: vi.fn() }))
vi.mock('@/features/documents/documents-client', () => ({
  listDocuments: vi.fn(),
  getDocument: vi.fn(),
  createDocument: vi.fn(),
  deleteDocument: vi.fn(),
  changeDocument: vi.fn(),
  undoDocument: vi.fn(),
  redoDocument: vi.fn(),
  updateDocument: vi.fn(),
}))
vi.mock('@/features/sources/source-functions', () => ({
  listSources: vi.fn(),
  deleteSource: vi.fn(),
}))
vi.mock('@/features/workflows/workflows-client', () => ({
  listWorkflows: vi.fn(),
  updateWorkflow: vi.fn(),
  deleteWorkflow: vi.fn(),
  freeWorkflowName: vi.fn(),
}))

const NONE: KeybindingsFile = { version: 1, bindings: {} }

async function openDialog(): Promise<HTMLElement> {
  await renderApp()
  await screen.findByRole('menubar', { name: 'Application' })
  useUiStore.getState().setShortcutsOpen(true)
  return screen.findByRole('dialog', { name: 'Keyboard shortcuts' })
}

function row(dialog: HTMLElement, label: string): HTMLElement {
  const item = [...dialog.querySelectorAll('li')].find(
    (candidate) =>
      candidate.firstElementChild?.firstElementChild?.textContent === label,
  )
  if (item === undefined) throw new Error(`no row for ${label}`)
  return item
}

function press(code: string, init: KeyboardEventInit = {}): void {
  fireEvent.keyDown(window, { code, ...init })
}

describe('the shortcuts dialog', () => {
  beforeEach(() => {
    resetStores()
    useLibraryStore.setState(INITIAL_LIBRARY_STATE)
    vi.mocked(listWorkflows).mockResolvedValue(workflowPage())
    vi.mocked(listDocuments).mockResolvedValue(documentPage())
    vi.mocked(listSources).mockResolvedValue([])
  })

  afterEach(() => {
    vi.resetAllMocks()
  })

  it('lists every action under its group, with its keys', async () => {
    const dialog = await openDialog()

    expect(within(dialog).getByRole('region', { name: 'Edit' })).toBeVisible()
    expect(within(dialog).getByRole('region', { name: 'View' })).toBeVisible()
    const undo = row(dialog, 'Undo')
    expect(within(undo).getByText('Ctrl+Z')).toBeVisible()
    expect(within(row(dialog, 'Redo')).getByText('Ctrl+Y')).toBeVisible()
  })

  it('searches by action name, group or key', async () => {
    const user = userEvent.setup()
    const dialog = await openDialog()
    const search = within(dialog).getByRole('searchbox', {
      name: 'Search shortcuts',
    })

    await user.type(search, 'ctrl+y')
    expect(within(dialog).getByText('Redo')).toBeVisible()
    expect(within(dialog).queryByText('Undo')).not.toBeInTheDocument()

    await user.clear(search)
    await user.type(search, 'zzzz')
    expect(
      within(dialog).getByText('No action or key matches that.'),
    ).toBeVisible()
  })

  it('changes a key by pressing the one wanted, and saves the whole file', async () => {
    const user = userEvent.setup()
    vi.mocked(saveKeybindings).mockResolvedValue(defaultKeybindingsView())
    const dialog = await openDialog()

    await user.click(
      within(row(dialog, 'Undo')).getByRole('button', {
        name: /Change the key/,
      }),
    )
    expect(
      within(dialog).getByText('Press the key you want, or Esc to cancel.'),
    ).toBeVisible()
    press('KeyU', { altKey: true })

    await waitFor(() => {
      expect(saveKeybindings).toHaveBeenCalledWith({
        revision: null,
        overrides: { version: 1, bindings: { 'edit.undo': ['alt+u'] } },
      })
    })
  })

  it('cancels recording with Escape without closing the dialog', async () => {
    const user = userEvent.setup()
    const dialog = await openDialog()

    await user.click(
      within(row(dialog, 'Undo')).getByRole('button', {
        name: /Change the key/,
      }),
    )
    press('Escape')

    await waitFor(() => {
      expect(
        within(dialog).queryByText(/Press the key you want/),
      ).not.toBeInTheDocument()
    })
    expect(
      screen.getByRole('dialog', { name: 'Keyboard shortcuts' }),
    ).toBeVisible()
    expect(saveKeybindings).not.toHaveBeenCalled()
  })

  it('refuses a key the browser keeps, and says so', async () => {
    const user = userEvent.setup()
    const dialog = await openDialog()

    await user.click(
      within(row(dialog, 'Undo')).getByRole('button', {
        name: /Change the key/,
      }),
    )
    press('KeyW', { ctrlKey: true })

    expect(await within(dialog).findByRole('alert')).toHaveTextContent(
      /kept by the browser/,
    )
    expect(saveKeybindings).not.toHaveBeenCalled()
  })

  it('asks before taking a key from another action, then saves both changes together', async () => {
    const user = userEvent.setup()
    vi.mocked(saveKeybindings).mockResolvedValue(defaultKeybindingsView())
    const dialog = await openDialog()

    await user.click(
      within(row(dialog, 'Fit the picture to the window')).getByRole('button', {
        name: /Change the key/,
      }),
    )
    press('KeyZ', { ctrlKey: true })

    const alert = await within(dialog).findByRole('alert')
    expect(alert).toHaveTextContent('already belongs to Undo')
    expect(saveKeybindings).not.toHaveBeenCalled()

    await user.click(
      within(alert).getByRole('button', { name: 'Move it here' }),
    )
    await waitFor(() => {
      expect(saveKeybindings).toHaveBeenCalledWith({
        revision: null,
        overrides: {
          version: 1,
          bindings: { 'view.fit': ['mod+z'], 'edit.undo': [] },
        },
      })
    })
  })

  it('leaves the key where it was when asked to', async () => {
    const user = userEvent.setup()
    const dialog = await openDialog()

    await user.click(
      within(row(dialog, 'Fit the picture to the window')).getByRole('button', {
        name: /Change the key/,
      }),
    )
    press('KeyZ', { ctrlKey: true })
    const alert = await within(dialog).findByRole('alert')
    await user.click(
      within(alert).getByRole('button', { name: 'Keep it there' }),
    )

    expect(within(dialog).queryByRole('alert')).not.toBeInTheDocument()
    expect(saveKeybindings).not.toHaveBeenCalled()
  })

  it('adds a key, takes keys off, and puts the defaults back for one action or all', async () => {
    const user = userEvent.setup()
    vi.mocked(getKeybindings).mockResolvedValue(
      keybindingsView(
        { version: 1, bindings: { 'edit.undo': ['alt+u'] } },
        '2026-01-01T00:00:00.000Z',
      ),
    )
    vi.mocked(saveKeybindings).mockImplementation(async ({ overrides }) =>
      keybindingsView(
        keybindingsFileSchema.parse(overrides),
        '2026-01-01T00:00:00.000Z',
      ),
    )
    const dialog = await openDialog()
    const undo = row(dialog, 'Undo')

    await user.click(within(undo).getByRole('button', { name: /Add a key/ }))
    press('KeyJ', { altKey: true })
    await waitFor(() => {
      expect(saveKeybindings).toHaveBeenLastCalledWith({
        revision: '2026-01-01T00:00:00.000Z',
        overrides: {
          version: 1,
          bindings: { 'edit.undo': ['alt+u', 'alt+j'] },
        },
      })
    })

    await user.click(
      within(undo).getByRole('button', { name: /Remove the keys/ }),
    )
    await waitFor(() => {
      expect(saveKeybindings).toHaveBeenLastCalledWith({
        revision: '2026-01-01T00:00:00.000Z',
        overrides: { version: 1, bindings: { 'edit.undo': [] } },
      })
    })

    await user.click(
      within(undo).getByRole('button', { name: /default keys back/ }),
    )
    await waitFor(() => {
      expect(saveKeybindings).toHaveBeenLastCalledWith({
        revision: '2026-01-01T00:00:00.000Z',
        overrides: NONE,
      })
    })

    await user.click(within(dialog).getByRole('button', { name: 'Reset all' }))
    await user.click(within(dialog).getByRole('button', { name: 'Reset all' }))
    await waitFor(() => {
      expect(saveKeybindings).toHaveBeenLastCalledWith({
        revision: '2026-01-01T00:00:00.000Z',
        overrides: NONE,
      })
    })
  })

  it('reads the keys again after a refusal, so the next try is made on what is saved now', async () => {
    const user = userEvent.setup()
    vi.mocked(saveKeybindings).mockRejectedValueOnce(new Error('Out of date.'))
    vi.mocked(saveKeybindings).mockResolvedValueOnce(defaultKeybindingsView())
    const dialog = await openDialog()
    vi.mocked(getKeybindings).mockResolvedValue(
      keybindingsView(
        { version: 1, bindings: { 'view.fit': ['alt+z'] } },
        '2026-02-01T00:00:00.000Z',
      ),
    )
    const undo = row(dialog, 'Undo')

    await user.click(
      within(undo).getByRole('button', { name: /Remove the keys/ }),
    )
    expect(await within(dialog).findByText('Out of date.')).toBeVisible()
    await waitFor(() =>
      expect(
        within(undo).getByRole('button', { name: /Remove the keys/ }),
      ).toBeEnabled(),
    )
    await user.click(
      within(undo).getByRole('button', { name: /Remove the keys/ }),
    )

    await waitFor(() => {
      expect(saveKeybindings).toHaveBeenLastCalledWith({
        revision: '2026-02-01T00:00:00.000Z',
        overrides: {
          version: 1,
          bindings: { 'view.fit': ['alt+z'], 'edit.undo': [] },
        },
      })
    })
  })

  it('only offers to reset what was changed', async () => {
    const dialog = await openDialog()

    expect(
      within(dialog).getByRole('button', { name: 'Reset all' }),
    ).toBeDisabled()
    expect(
      within(row(dialog, 'Undo')).getByRole('button', {
        name: /default keys back/,
      }),
    ).toBeDisabled()
  })

  it('shows a new key at once, before the server has saved it, and uses it', async () => {
    const user = userEvent.setup()
    vi.mocked(saveKeybindings).mockReturnValue(new Promise(() => {}))
    const dialog = await openDialog()

    await user.click(
      within(row(dialog, 'Undo')).getByRole('button', {
        name: /Change the key/,
      }),
    )
    press('KeyU', { altKey: true })

    expect(await within(row(dialog, 'Undo')).findByText('Alt+U')).toBeVisible()
    expect(within(row(dialog, 'Undo')).queryByText('Ctrl+Z')).toBeNull()
  })

  it('puts the keys back as they were when a save is refused', async () => {
    const user = userEvent.setup()
    vi.mocked(saveKeybindings).mockRejectedValue(new Error('Nope, not that.'))
    const dialog = await openDialog()

    await user.click(
      within(row(dialog, 'Undo')).getByRole('button', {
        name: /Remove the keys/,
      }),
    )

    expect(await within(dialog).findByRole('alert')).toBeVisible()
    expect(within(row(dialog, 'Undo')).getByText('Ctrl+Z')).toBeVisible()
  })

  it('shows why a save was refused', async () => {
    const user = userEvent.setup()
    vi.mocked(saveKeybindings).mockRejectedValue(new Error('Nope, not that.'))
    const dialog = await openDialog()

    await user.click(
      within(row(dialog, 'Undo')).getByRole('button', {
        name: /Remove the keys/,
      }),
    )

    expect(await within(dialog).findByRole('alert')).toHaveTextContent(
      'Nope, not that.',
    )
  })

  it('closes with Escape', async () => {
    const user = userEvent.setup()
    await openDialog()

    await user.keyboard('{Escape}')

    await waitFor(() => {
      expect(
        screen.queryByRole('dialog', { name: 'Keyboard shortcuts' }),
      ).not.toBeInTheDocument()
    })
    expect(useUiStore.getState().shortcutsOpen).toBe(false)
  })
})
