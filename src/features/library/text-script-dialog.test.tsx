import { screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { act } from 'react'
import { beforeEach, describe, expect, it, vi } from 'vitest'

import { TextScriptDialog } from '@/features/library/text-script-dialog'
import type { TextScriptView } from '@/features/sources/picture-text'
import {
  getTextScript,
  saveTextScript,
} from '@/features/sources/text-script-client'
import { resetStores } from '@/store/reset-stores'
import { useUiStore } from '@/store/ui-store'
import { renderWithQuery } from '@/test/render-with-query'

vi.mock('@/features/sources/text-script-client', () => ({
  getTextScript: vi.fn(),
  saveTextScript: vi.fn(),
}))

const read = vi.mocked(getTextScript)
const save = vi.mocked(saveTextScript)

const VIEW: TextScriptView = {
  script: 'latin',
  updatedAt: null,
  scripts: [
    { id: 'latin', name: 'Latin', languages: 'English, French, German' },
    { id: 'greek', name: 'Greek', languages: 'Greek' },
  ],
}

function openDialog(): void {
  act(() => {
    useUiStore.getState().setTextScriptOpen(true)
  })
}

beforeEach(() => {
  resetStores()
  read.mockReset()
  save.mockReset()
})

describe('TextScriptDialog (AI tools decision 93)', () => {
  it("shows the person's script among the scripts, each with its languages", async () => {
    read.mockResolvedValue(VIEW)
    renderWithQuery(<TextScriptDialog />)
    openDialog()
    expect(await screen.findByRole('radio', { name: /Latin/ })).toBeChecked()
    expect(screen.getByRole('radio', { name: /Greek/ })).not.toBeChecked()
    expect(screen.getByText('English, French, German')).toBeInTheDocument()
  })

  it('saves another script and closes', async () => {
    read.mockResolvedValue(VIEW)
    save.mockResolvedValue({ ...VIEW, script: 'greek' })
    renderWithQuery(<TextScriptDialog />)
    openDialog()
    await userEvent.click(await screen.findByRole('radio', { name: /Greek/ }))
    await userEvent.click(screen.getByRole('button', { name: 'Save' }))
    expect(save).toHaveBeenCalledWith({ revision: null, script: 'greek' })
    expect(useUiStore.getState().textScriptOpen).toBe(false)
  })

  it('says why a script was refused, and stays open', async () => {
    read.mockResolvedValue(VIEW)
    save.mockRejectedValue(new Error('Choose one of these scripts: latin.'))
    renderWithQuery(<TextScriptDialog />)
    openDialog()
    await userEvent.click(await screen.findByRole('button', { name: 'Save' }))
    expect(await screen.findByRole('alert')).toHaveTextContent(
      'Choose one of these scripts',
    )
    expect(useUiStore.getState().textScriptOpen).toBe(true)
  })

  it('says when the scripts could not be loaded', async () => {
    read.mockRejectedValue(new Error('down'))
    renderWithQuery(<TextScriptDialog />)
    openDialog()
    expect(await screen.findByRole('alert')).toBeInTheDocument()
  })
})
