import { act, render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { beforeEach, describe, expect, it, vi } from 'vitest'

import { AiRunPlace } from '@/features/ai/ai-run-place'
import { MaskRemoveBackground } from '@/features/masks/mask-remove-background'
import { useUiStore } from '@/store/ui-store'

const run = vi.hoisted(() => ({
  runRemoveBackground: vi.fn(),
  webGpuAvailable: vi.fn(),
}))

vi.mock('@/features/ai/remove-background-run', async (original) => ({
  ...(await original<typeof import('@/features/ai/remove-background-run')>()),
  runRemoveBackground: run.runRemoveBackground,
}))
vi.mock('@/features/ai/browser-onnx', () => ({
  webGpuAvailable: run.webGpuAvailable,
}))

const LAYER = { id: 'layer-1', name: 'Photo' }
const OTHER = { id: 'layer-2', name: 'Sky' }

describe('MaskRemoveBackground', () => {
  beforeEach(() => {
    run.runRemoveBackground.mockReset()
    run.webGpuAvailable.mockResolvedValue(true)
    useUiStore.setState({ aiRunPlace: AiRunPlace.Server, aiToolRunChoices: {} })
  })

  it("adds the layer's matte to its mask on the server, as the CLI does", async () => {
    const user = userEvent.setup()
    run.runRemoveBackground.mockResolvedValue(undefined)
    render(
      <MaskRemoveBackground
        documentId="doc"
        stepId="layer-1"
        layers={[LAYER]}
      />,
    )
    await user.click(screen.getByRole('button', { name: 'Remove background' }))
    expect(run.runRemoveBackground).toHaveBeenCalledWith(
      { documentId: 'doc', stepId: 'layer-1', fromId: 'layer-1', mode: 'add' },
      { browser: false },
      expect.any(AbortSignal),
      expect.any(Function),
    )
  })

  it('works it out in the browser when the switches say so (AI tools decision 7)', async () => {
    const user = userEvent.setup()
    run.runRemoveBackground.mockResolvedValue(undefined)
    useUiStore.setState({ aiRunPlace: AiRunPlace.Browser })
    render(
      <MaskRemoveBackground
        documentId="doc"
        stepId="layer-1"
        layers={[LAYER]}
      />,
    )
    await user.click(
      await screen.findByRole('button', { name: 'Remove background' }),
    )
    expect(run.runRemoveBackground.mock.calls[0]?.[1]).toEqual({
      browser: true,
    })
  })

  it('shows how far it is and stops when cancelled', async () => {
    const user = userEvent.setup()
    let report: (phase: string, fraction: number) => void = () => {}
    let signal: AbortSignal | undefined
    run.runRemoveBackground.mockImplementation(
      (_request, _where, given: AbortSignal, onProgress) =>
        new Promise<void>((resolve) => {
          report = onProgress
          signal = given
          given.addEventListener('abort', () => resolve())
        }),
    )
    render(
      <MaskRemoveBackground
        documentId="doc"
        stepId="layer-1"
        layers={[LAYER]}
      />,
    )
    await user.click(screen.getByRole('button', { name: 'Remove background' }))
    act(() => report('downloading', 0.4))
    expect(
      screen.getByRole('progressbar', { name: 'Downloading the model' }),
    ).toHaveAttribute('aria-valuenow', '40')
    expect(screen.getByRole('status')).toHaveTextContent(
      'Downloading the model… 40%',
    )
    await user.click(screen.getByRole('button', { name: 'Cancel' }))
    expect(signal?.aborted).toBe(true)
    expect(
      await screen.findByRole('button', { name: 'Remove background' }),
    ).toBeEnabled()
  })

  it('says only that it failed, and keeps the cause for the console', async () => {
    const user = userEvent.setup()
    const logged = vi.spyOn(console, 'error').mockImplementation(() => {})
    const cause = new Error('The GPU ran out of memory.')
    run.runRemoveBackground.mockRejectedValue(cause)
    render(
      <MaskRemoveBackground
        documentId="doc"
        stepId="layer-1"
        layers={[LAYER]}
      />,
    )
    await user.click(screen.getByRole('button', { name: 'Remove background' }))
    const alert = await screen.findByRole('alert')
    expect(alert).toHaveTextContent('Remove background failed.')
    expect(alert).not.toHaveTextContent('GPU')
    expect(logged).toHaveBeenCalledWith('Remove background failed', cause)
    logged.mockRestore()
  })

  it('cannot run in a browser with no WebGPU, and says so', async () => {
    run.webGpuAvailable.mockResolvedValue(false)
    useUiStore.setState({ aiRunPlace: AiRunPlace.Browser })
    render(
      <MaskRemoveBackground
        documentId="doc"
        stepId="layer-1"
        layers={[LAYER]}
      />,
    )
    expect(await screen.findByText(/no WebGPU/)).toBeInTheDocument()
    expect(
      screen.getByRole('button', { name: 'Remove background' }),
    ).toBeDisabled()
  })

  it('says when the matte is added, so the form can close', async () => {
    const user = userEvent.setup()
    run.runRemoveBackground.mockResolvedValue(undefined)
    const onAdded = vi.fn()
    render(
      <MaskRemoveBackground
        documentId="doc"
        stepId="layer-1"
        layers={[LAYER]}
        onAdded={onAdded}
      />,
    )
    await user.click(screen.getByRole('button', { name: 'Remove background' }))
    await waitFor(() => {
      expect(onAdded).toHaveBeenCalledTimes(1)
    })
  })

  it('lets a mask take any pixel layer, and say how the matte joins it', async () => {
    const user = userEvent.setup()
    run.runRemoveBackground.mockResolvedValue(undefined)
    render(
      <MaskRemoveBackground
        documentId="doc"
        stepId="mask-layer"
        layers={[LAYER, OTHER]}
        joinable
      />,
    )
    await user.selectOptions(screen.getByLabelText('Picture from'), 'layer-2')
    await user.click(screen.getByRole('radio', { name: 'Subtract' }))
    await user.click(screen.getByRole('button', { name: 'Remove background' }))
    expect(run.runRemoveBackground.mock.calls[0]?.[0]).toEqual({
      documentId: 'doc',
      stepId: 'mask-layer',
      fromId: 'layer-2',
      mode: 'subtract',
    })
  })
})
