import { render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { beforeEach, describe, expect, it, vi } from 'vitest'

import { DepthRunPhase } from '@/features/portrait-focus/portrait-depth-run'
import { PortraitFocusOptions } from '@/features/portrait-focus/portrait-focus-options'
import {
  DEPTH_NOT_WORKED_OUT,
  DEPTH_OUT_OF_DATE,
  createPortraitFocusStep,
} from '@/features/portrait-focus/portrait-focus'
import { usePortraitDepthStore } from '@/store/portrait-depth-store'

const calls = vi.hoisted(() => ({
  startPortraitDepth: vi.fn(),
  cancelPortraitDepth: vi.fn(),
  setPortraitFocus: vi.fn(),
}))

vi.mock('@/features/portrait-focus/portrait-depth-start', () => ({
  startPortraitDepth: calls.startPortraitDepth,
  cancelPortraitDepth: calls.cancelPortraitDepth,
}))
vi.mock('@/features/pipeline/pipeline-actions', () => ({
  setPortraitFocus: calls.setPortraitFocus,
}))

const SETTINGS = { focus: 0.8, strength: 40, depthOfField: 0.2 }
const WITH_DEPTH = {
  ...createPortraitFocusStep(SETTINGS),
  depth: { digest: 'd'.repeat(64), from: 'a'.repeat(64) },
}

describe("Portrait focus's options (AI tools decisions 27 and 30)", () => {
  beforeEach(() => {
    calls.startPortraitDepth.mockReset()
    calls.cancelPortraitDepth.mockReset()
    calls.setPortraitFocus.mockReset()
    usePortraitDepthStore.setState({ runs: {}, failures: {} })
  })

  it('shows the focus and depth of field as percentages and the blur strength', () => {
    render(
      <PortraitFocusOptions
        documentId="doc"
        step={WITH_DEPTH}
        outOfDate={false}
      />,
    )
    expect(screen.getByRole('textbox', { name: 'Focus value' })).toHaveValue(
      '80',
    )
    expect(
      screen.getByRole('textbox', { name: 'Blur strength value' }),
    ).toHaveValue('40')
    expect(
      screen.getByRole('textbox', { name: 'Depth of field value' }),
    ).toHaveValue('20')
    expect(screen.queryByRole('button', { name: /Work out/ })).toBeNull()
  })

  it('saves a typed focus as a depth from 0 to 1', async () => {
    const user = userEvent.setup()
    render(
      <PortraitFocusOptions
        documentId="doc"
        step={WITH_DEPTH}
        outOfDate={false}
      />,
    )
    const focus = screen.getByRole('textbox', { name: 'Focus value' })
    await user.clear(focus)
    await user.type(focus, '35{Enter}')
    await vi.waitFor(() =>
      expect(calls.setPortraitFocus).toHaveBeenCalledWith(
        'doc',
        WITH_DEPTH.id,
        {
          ...SETTINGS,
          focus: 0.35,
        },
      ),
    )
  })

  it('says the depth is out of date, and works it out again when asked', async () => {
    const user = userEvent.setup()
    render(
      <PortraitFocusOptions documentId="doc" step={WITH_DEPTH} outOfDate />,
    )
    expect(screen.getByText(DEPTH_OUT_OF_DATE)).toBeInTheDocument()
    await user.click(screen.getByRole('button', { name: 'Work out again' }))
    expect(calls.startPortraitDepth).toHaveBeenCalledWith({
      documentId: 'doc',
      stepId: WITH_DEPTH.id,
    })
  })

  it('offers to work the depth out when it has none', () => {
    render(
      <PortraitFocusOptions
        documentId="doc"
        step={createPortraitFocusStep(SETTINGS)}
        outOfDate={false}
      />,
    )
    expect(screen.getByText(DEPTH_NOT_WORKED_OUT)).toBeInTheDocument()
    expect(
      screen.getByRole('button', { name: 'Work out the depth' }),
    ).toBeInTheDocument()
  })

  it('shows how far working it out has got, with a Cancel', async () => {
    const user = userEvent.setup()
    usePortraitDepthStore.setState({
      runs: {
        [WITH_DEPTH.id]: {
          documentId: 'doc',
          phase: DepthRunPhase.Downloading,
          fraction: 0.25,
        },
      },
    })
    render(
      <PortraitFocusOptions documentId="doc" step={WITH_DEPTH} outOfDate />,
    )
    expect(screen.getByText('Downloading the model… 25%')).toBeInTheDocument()
    await user.click(screen.getByRole('button', { name: 'Cancel' }))
    expect(calls.cancelPortraitDepth).toHaveBeenCalledWith(WITH_DEPTH.id)
  })

  it('says why the last run failed', () => {
    usePortraitDepthStore.setState({
      failures: { [WITH_DEPTH.id]: 'It failed.' },
    })
    render(
      <PortraitFocusOptions
        documentId="doc"
        step={WITH_DEPTH}
        outOfDate={false}
      />,
    )
    expect(screen.getByRole('alert')).toHaveTextContent('It failed.')
  })
})
