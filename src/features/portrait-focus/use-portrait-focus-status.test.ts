import { renderHook } from '@testing-library/react'
import { beforeEach, describe, expect, it } from 'vitest'

import { createSharpStep } from '@/features/pipeline/pipeline'
import { DepthRunPhase } from '@/features/portrait-focus/portrait-depth-run'
import {
  DEPTH_NOT_WORKED_OUT,
  DEPTH_OUT_OF_DATE,
  createPortraitFocusStep,
} from '@/features/portrait-focus/portrait-focus'
import { usePortraitFocusStatus } from '@/features/portrait-focus/use-portrait-focus-status'
import { usePortraitDepthStore } from '@/store/portrait-depth-store'

const STEP = {
  ...createPortraitFocusStep(),
  depth: { digest: 'd'.repeat(64), from: 'a'.repeat(64) },
}

describe("what a Portrait focus step's row says about its depth (AI tools decisions 25 and 30)", () => {
  beforeEach(() => {
    usePortraitDepthStore.setState({ runs: {}, failures: {} })
  })

  it('says nothing for a step whose depth is in order, or for another kind of step', () => {
    expect(
      renderHook(() => usePortraitFocusStatus(STEP, false, undefined)).result
        .current,
    ).toBeUndefined()
    expect(
      renderHook(() =>
        usePortraitFocusStatus(createSharpStep('flip'), true, 'Nope.'),
      ).result.current,
    ).toBeUndefined()
  })

  it('says the depth is out of date, or not worked out yet', () => {
    expect(
      renderHook(() => usePortraitFocusStatus(STEP, true, undefined)).result
        .current,
    ).toEqual({ text: DEPTH_OUT_OF_DATE, problem: true })
    expect(
      renderHook(() =>
        usePortraitFocusStatus(
          createPortraitFocusStep(),
          false,
          DEPTH_NOT_WORKED_OUT,
        ),
      ).result.current,
    ).toEqual({ text: DEPTH_NOT_WORKED_OUT, problem: true })
  })

  it('shows how far working it out has got, before anything else', () => {
    usePortraitDepthStore.setState({
      runs: {
        [STEP.id]: {
          documentId: 'doc',
          phase: DepthRunPhase.Working,
          fraction: 0.4,
        },
      },
      failures: { [STEP.id]: 'Old failure.' },
    })
    expect(
      renderHook(() => usePortraitFocusStatus(STEP, true, undefined)).result
        .current,
    ).toEqual({ text: 'Working out the depth 40%', problem: false })
  })
})
