import { act, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { beforeEach, describe, expect, it, vi } from 'vitest'

import { AiRunPlace } from '@/features/ai/ai-run-place'
import { MaskClickSelect } from '@/features/masks/mask-click-select'
import { resetStores } from '@/store/reset-stores'
import { useClickSelectStore } from '@/store/click-select-store'
import { useUiStore } from '@/store/ui-store'
import { renderWithQuery } from '@/test/render-with-query'

const run = vi.hoisted(() => ({
  created: [] as Array<{ place: unknown; where: unknown }>,
  preview: vi.fn(),
  apply: vi.fn(),
  close: vi.fn(),
  forgetLayer: vi.fn(),
  webGpuAvailable: vi.fn(),
}))

vi.mock('@/features/ai/click-select-run', async (original) => ({
  ...(await original<typeof import('@/features/ai/click-select-run')>()),
  ClickSelectRun: class {
    constructor(place: unknown, where: unknown) {
      run.created.push({ place, where })
    }
    preview = run.preview
    apply = run.apply
    close = run.close
    forgetLayer = run.forgetLayer
  },
}))
vi.mock('@/features/ai/browser-onnx', () => ({
  webGpuAvailable: run.webGpuAvailable,
}))

const LAYER = { id: 'layer-1', name: 'Photo' }
const OTHER = { id: 'layer-2', name: 'Sky' }
const SELECTION = {
  greys: Uint8Array.of(255),
  width: 1,
  height: 1,
  left: 0,
  top: 0,
}
const ADD = { x: 4, y: 5, include: true }

function session() {
  return useClickSelectStore.getState().sessions.doc
}

function click(point = ADD) {
  act(() => useClickSelectStore.getState().addPoint('doc', point))
}

describe('MaskClickSelect (AI tools decisions 12 to 15)', () => {
  beforeEach(() => {
    resetStores()
    run.created.length = 0
    run.preview.mockReset().mockResolvedValue(SELECTION)
    run.apply.mockReset().mockResolvedValue(undefined)
    run.close.mockReset().mockResolvedValue(undefined)
    run.webGpuAvailable.mockResolvedValue(true)
    useUiStore.setState({ aiRunPlace: AiRunPlace.Server, aiToolRunChoices: {} })
  })

  it('starts on the layer with no clicks, says how to use it, and cannot apply yet', () => {
    renderWithQuery(
      <MaskClickSelect documentId="doc" stepId="layer-1" layers={[LAYER]} />,
    )
    expect(session()).toMatchObject({
      stepId: 'layer-1',
      fromId: 'layer-1',
      marks: [],
    })
    expect(screen.getByText(/Click on the object/)).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Apply' })).toBeDisabled()
    expect(run.created).toEqual([
      {
        place: { documentId: 'doc', stepId: 'layer-1', fromId: 'layer-1' },
        where: { browser: false },
      },
    ])
  })

  it('shows what each set of clicks selects, as the server works it out', async () => {
    renderWithQuery(
      <MaskClickSelect documentId="doc" stepId="layer-1" layers={[LAYER]} />,
    )
    click()
    await waitFor(() => expect(session()?.selection).toBe(SELECTION))
    expect(run.preview).toHaveBeenCalledWith(
      { points: [ADD] },
      expect.any(AbortSignal),
      expect.any(Function),
    )
    expect(screen.getByRole('button', { name: 'Apply' })).toBeEnabled()
  })

  it('stops the last preview when the person clicks again', async () => {
    const signals: AbortSignal[] = []
    run.preview.mockImplementation((_prompt, signal: AbortSignal) => {
      signals.push(signal)
      return new Promise(() => {})
    })
    renderWithQuery(
      <MaskClickSelect documentId="doc" stepId="layer-1" layers={[LAYER]} />,
    )
    click()
    await waitFor(() => expect(signals).toHaveLength(1))
    click({ x: 9, y: 9, include: false })
    await waitFor(() => expect(signals).toHaveLength(2))
    expect(signals[0]?.aborted).toBe(true)
    expect(signals[1]?.aborted).toBe(false)
  })

  it('adds the selection to the mask with Apply, as the CLI does, then closes', async () => {
    const user = userEvent.setup()
    const added = vi.fn()
    renderWithQuery(
      <MaskClickSelect
        documentId="doc"
        stepId="layer-1"
        layers={[LAYER]}
        joinable
        onAdded={added}
      />,
    )
    click()
    await user.click(screen.getByRole('radio', { name: 'Subtract' }))
    await user.click(await screen.findByRole('button', { name: 'Apply' }))
    expect(run.apply).toHaveBeenCalledWith(
      { points: [ADD] },
      { mode: 'subtract', strength: 100 },
      expect.any(AbortSignal),
      expect.any(Function),
    )
    await waitFor(() => expect(added).toHaveBeenCalled())
  })

  it('takes back the last click and clears them all', async () => {
    const user = userEvent.setup()
    renderWithQuery(
      <MaskClickSelect documentId="doc" stepId="layer-1" layers={[LAYER]} />,
    )
    click()
    click({ x: 1, y: 1, include: false })
    await user.click(screen.getByRole('button', { name: 'Undo last click' }))
    expect(session()?.marks).toHaveLength(1)
    await user.click(screen.getByRole('button', { name: 'Clear clicks' }))
    expect(session()?.marks).toEqual([])
  })

  it('starts again on another layer, and stops when it closes', async () => {
    const user = userEvent.setup()
    const { unmount } = renderWithQuery(
      <MaskClickSelect
        documentId="doc"
        stepId="mask-layer"
        layers={[LAYER, OTHER]}
      />,
    )
    click()
    await user.selectOptions(
      screen.getByRole('combobox', { name: 'Picture from' }),
      'layer-2',
    )
    expect(session()).toMatchObject({ fromId: 'layer-2', marks: [] })
    unmount()
    expect(session()).toBeUndefined()
    expect(run.close).toHaveBeenCalled()
  })

  it('works in the browser when the switches say so, and says why it cannot without WebGPU', async () => {
    useUiStore.setState({ aiRunPlace: AiRunPlace.Browser })
    run.webGpuAvailable.mockResolvedValue(false)
    renderWithQuery(
      <MaskClickSelect documentId="doc" stepId="layer-1" layers={[LAYER]} />,
    )
    expect(
      await screen.findByText(/Not available in this browser/),
    ).toBeInTheDocument()
    expect(run.created.at(-1)?.where).toEqual({ browser: true })
  })

  it('says only that it failed, and keeps the cause for the console', async () => {
    const logged = vi.spyOn(console, 'error').mockImplementation(() => {})
    run.preview.mockRejectedValue(new Error('GPU lost'))
    renderWithQuery(
      <MaskClickSelect documentId="doc" stepId="layer-1" layers={[LAYER]} />,
    )
    click()
    expect(await screen.findByRole('alert')).toHaveTextContent(
      'Click to select failed.',
    )
    expect(logged).toHaveBeenCalled()
    logged.mockRestore()
  })
})
