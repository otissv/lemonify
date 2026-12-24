import { screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, describe, expect, it, vi } from 'vitest'

import { AddWorkflowDialog } from '@/features/workflows/add-workflow-dialog'
import { renderWithQuery } from '@/test/render-with-query'
import { workflowView } from '@/test/workflow-fixtures'
import {
  createWorkflow,
  freeWorkflowName,
} from '@/features/workflows/workflows-client'

const navigate = vi.fn()

vi.mock('@tanstack/react-router', () => ({
  useNavigate: () => navigate,
}))

vi.mock('@/features/workflows/workflows-client', () => ({
  createWorkflow: vi.fn(),
  freeWorkflowName: vi.fn(),
  updateWorkflow: vi.fn(),
  deleteWorkflow: vi.fn(),
}))

afterEach(() => {
  vi.resetAllMocks()
})

describe('AddWorkflowDialog', () => {
  it('suggests the next free name', async () => {
    vi.mocked(freeWorkflowName).mockResolvedValue('Workflow 1')
    const user = userEvent.setup()
    renderWithQuery(<AddWorkflowDialog />)

    await user.click(screen.getByRole('button', { name: 'Add workflow' }))

    expect(await screen.findByDisplayValue('Workflow 1')).toBeVisible()
  })

  it('selects the suggestion when it arrives, so typing replaces it', async () => {
    let answer: (name: string) => void = () => {}
    vi.mocked(freeWorkflowName).mockReturnValue(
      new Promise((resolve) => {
        answer = resolve
      }),
    )
    const user = userEvent.setup()
    renderWithQuery(<AddWorkflowDialog />)

    await user.click(screen.getByRole('button', { name: 'Add workflow' }))
    expect(screen.getByLabelText('Name')).toHaveFocus()
    answer('Workflow 1')
    await screen.findByDisplayValue('Workflow 1')
    await user.keyboard('Holiday photos')

    expect(screen.getByLabelText('Name')).toHaveValue('Holiday photos')
  })

  it('keeps a name typed before the suggestion arrives', async () => {
    let answer: (name: string) => void = () => {}
    vi.mocked(freeWorkflowName).mockReturnValue(
      new Promise((resolve) => {
        answer = resolve
      }),
    )
    vi.mocked(createWorkflow).mockResolvedValue(
      workflowView('wf-1', 'Holiday photos'),
    )
    const user = userEvent.setup()
    renderWithQuery(<AddWorkflowDialog />)

    await user.click(screen.getByRole('button', { name: 'Add workflow' }))
    await user.type(screen.getByLabelText('Name'), 'Holiday photos')
    answer('Workflow 1')
    await user.click(screen.getByRole('button', { name: 'Create' }))

    expect(createWorkflow).toHaveBeenCalledWith({ name: 'Holiday photos' })
  })
})
