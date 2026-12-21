import { act, renderHook } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import {
  SCREEN_SETTLE_MS,
  useScreenView,
} from '@/features/documents/use-screen-view'
import { initialViewport } from '@/features/viewport/viewport'
import type { ViewFrame } from '@/features/viewport/viewport'
import { resetStores } from '@/store/reset-stores'
import { useUiStore } from '@/store/ui-store'

const FRAME: ViewFrame = {
  viewWidth: 800,
  viewHeight: 600,
  pictureWidth: 4000,
  pictureHeight: 3000,
  pixelRatio: 2,
}

beforeEach(() => {
  resetStores()
  vi.useFakeTimers()
})

afterEach(() => {
  vi.useRealTimers()
})

describe('the view of the canvas the engine draws for (decisions 27 and 28 of the browser preview to-do)', () => {
  it('is unknown until the window is measured', () => {
    const { result } = renderHook(() => useScreenView('doc'))

    expect(result.current).toBeUndefined()
  })

  it('is the window and the view the picture opens at, once it is measured', () => {
    act(() => {
      useUiStore.getState().setViewFrame('doc', FRAME)
    })
    const { result } = renderHook(() => useScreenView('doc'))

    expect(result.current).toEqual({
      frame: FRAME,
      viewport: initialViewport(FRAME),
    })
  })

  it('follows zooming and panning once they settle, not at every move', () => {
    act(() => {
      useUiStore.getState().setViewFrame('doc', FRAME)
    })
    const { result } = renderHook(() => useScreenView('doc'))
    const before = result.current

    act(() => {
      useUiStore.getState().setViewport('doc', { zoom: 1, x: 0.4, y: 0.5 })
    })
    act(() => {
      vi.advanceTimersByTime(SCREEN_SETTLE_MS / 2)
    })
    expect(result.current).toBe(before)
    act(() => {
      useUiStore.getState().setViewport('doc', { zoom: 2, x: 0.5, y: 0.5 })
    })
    act(() => {
      vi.advanceTimersByTime(SCREEN_SETTLE_MS)
    })

    expect(result.current).toEqual({
      frame: FRAME,
      viewport: { zoom: 2, x: 0.5, y: 0.5 },
    })
  })

  it('keeps the view inside what the window allows', () => {
    act(() => {
      useUiStore.getState().setViewFrame('doc', FRAME)
      useUiStore.getState().setViewport('doc', { zoom: 1000, x: 0.5, y: 0.5 })
    })

    const { result } = renderHook(() => useScreenView('doc'))

    expect(result.current?.viewport.zoom).toBe(32)
  })
})
