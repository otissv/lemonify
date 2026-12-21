import { render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { beforeEach, describe, expect, it, vi } from 'vitest'

import {
  AiRunPlace,
  NO_WEBGPU,
  ToolRunChoice,
} from '@/features/ai/ai-run-place'
import { AiToolsDialog } from '@/features/ai/ai-tools-dialog'
import { AiToolId } from '@/features/ai/ai-tools'
import { useUiStore } from '@/store/ui-store'

const gpu = vi.hoisted(() => ({ webGpuAvailable: vi.fn() }))
vi.mock('@/features/ai/browser-onnx', () => ({
  webGpuAvailable: gpu.webGpuAvailable,
}))

describe('Edit > AI tools (AI tools decision 7)', () => {
  beforeEach(() => {
    gpu.webGpuAvailable.mockResolvedValue(true)
    useUiStore.setState({
      aiToolsOpen: true,
      aiRunPlace: AiRunPlace.Server,
      aiToolRunChoices: {},
    })
  })

  it('runs the AI tools on the server until Browser is chosen, and keeps the choice in this browser', async () => {
    const user = userEvent.setup()
    render(<AiToolsDialog />)
    expect(screen.getByRole('radio', { name: 'Server' })).toBeChecked()
    await user.click(await screen.findByRole('radio', { name: 'Browser' }))
    expect(useUiStore.getState().aiRunPlace).toBe(AiRunPlace.Browser)
  })

  it("sets a tool's own switch over the global one", async () => {
    const user = userEvent.setup()
    render(<AiToolsDialog />)
    await user.selectOptions(
      screen.getByLabelText('Remove background runs on'),
      ToolRunChoice.Browser,
    )
    expect(useUiStore.getState().aiToolRunChoices).toEqual({
      [AiToolId.RemoveBackground]: ToolRunChoice.Browser,
    })
  })

  it('offers the switch for Click to select too (AI tools decision 13)', async () => {
    const user = userEvent.setup()
    render(<AiToolsDialog />)
    await user.selectOptions(
      screen.getByLabelText('Click to select runs on'),
      ToolRunChoice.Server,
    )
    expect(useUiStore.getState().aiToolRunChoices).toEqual({
      [AiToolId.ClickSelect]: ToolRunChoice.Server,
    })
  })

  it('offers the switch for Object removal too (AI tools decision 17)', async () => {
    const user = userEvent.setup()
    render(<AiToolsDialog />)
    await user.selectOptions(
      screen.getByLabelText('Object removal runs on'),
      ToolRunChoice.Browser,
    )
    expect(useUiStore.getState().aiToolRunChoices).toEqual({
      [AiToolId.ObjectRemoval]: ToolRunChoice.Browser,
    })
  })

  it('offers the switch for Depth map too (AI tools decision 22)', async () => {
    const user = userEvent.setup()
    render(<AiToolsDialog />)
    await user.selectOptions(
      screen.getByLabelText('Depth map runs on'),
      ToolRunChoice.Browser,
    )
    expect(useUiStore.getState().aiToolRunChoices).toEqual({
      [AiToolId.DepthMap]: ToolRunChoice.Browser,
    })
  })

  it('greys Browser out, with the reason, where WebGPU is missing', async () => {
    gpu.webGpuAvailable.mockResolvedValue(false)
    render(<AiToolsDialog />)
    expect(await screen.findByText(NO_WEBGPU)).toBeInTheDocument()
    expect(screen.getByRole('radio', { name: 'Browser' })).toBeDisabled()
    for (const option of screen.getAllByRole('option', { name: 'Browser' }))
      expect(option).toBeDisabled()
  })
})
