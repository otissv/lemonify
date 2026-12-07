import { act, fireEvent, render, screen } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import {
  createColourLayerStep,
  createGradientLayerStep,
} from '@/features/pipeline/fill-layer-kinds'
import { STEP_COMMIT_DELAY_MS } from '@/features/pipeline/use-step-draft'

import { FillLayerOptions } from './fill-layer-options'

beforeEach(() => {
  vi.useFakeTimers()
})

afterEach(() => {
  vi.useRealTimers()
})

function settle(): void {
  act(() => {
    vi.advanceTimersByTime(STEP_COMMIT_DELAY_MS)
  })
}

describe("a fill layer's options (fill layers to-do)", () => {
  it("changes a gradient layer's type as one change", () => {
    const step = createGradientLayerStep()
    const onCommit = vi.fn()
    render(<FillLayerOptions step={step} onCommit={onCommit} />)

    fireEvent.click(screen.getByRole('radio', { name: 'Radial' }))
    settle()

    expect(onCommit).toHaveBeenCalledTimes(1)
    expect(onCommit).toHaveBeenCalledWith({ ...step.fill, type: 'radial' })
  })

  it('moves where the gradient starts and ends, as shares of the canvas', () => {
    const step = createGradientLayerStep()
    const onCommit = vi.fn()
    render(<FillLayerOptions step={step} onCommit={onCommit} />)

    fireEvent.change(screen.getByLabelText('End down (%)'), {
      target: { value: '100' },
    })
    settle()

    expect(onCommit).toHaveBeenCalledWith({ ...step.fill, to: [100, 100] })
  })

  it('keeps the ends apart: an end typed onto the other is not taken', () => {
    const step = createGradientLayerStep()
    const onCommit = vi.fn()
    render(<FillLayerOptions step={step} onCommit={onCommit} />)

    fireEvent.change(screen.getByLabelText('End across (%)'), {
      target: { value: '0' },
    })
    settle()

    expect(onCommit).not.toHaveBeenCalled()
  })

  it('edits the colour stops like the gradient tool', () => {
    const step = createGradientLayerStep()
    const onCommit = vi.fn()
    render(<FillLayerOptions step={step} onCommit={onCommit} />)

    fireEvent.click(screen.getByRole('button', { name: 'Add a colour stop' }))
    settle()

    expect(onCommit.mock.calls[0]?.[0].stops).toHaveLength(3)
  })

  it("shows a colour layer's colour, and no gradient", () => {
    render(
      <FillLayerOptions
        step={createColourLayerStep({ colour: '#ff8000' })}
        onCommit={vi.fn()}
      />,
    )

    expect(screen.getByText('Colour')).toBeInTheDocument()
    expect(screen.queryByRole('radio', { name: 'Radial' })).toBeNull()
  })
})
