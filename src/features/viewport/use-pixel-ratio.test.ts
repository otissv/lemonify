import { act, renderHook } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import { usePixelRatio } from '@/features/viewport/use-pixel-ratio'

type Listener = () => void

const listeners = new Map<string, Listener>()
const realRatio = window.devicePixelRatio

function setRatio(ratio: number): void {
  Object.defineProperty(window, 'devicePixelRatio', {
    configurable: true,
    value: ratio,
  })
}

beforeEach(() => {
  listeners.clear()
  vi.spyOn(window, 'matchMedia').mockImplementation(
    (query: string) =>
      ({
        media: query,
        matches: true,
        addEventListener: (_type: string, listener: Listener) => {
          listeners.set(query, listener)
        },
        removeEventListener: (_type: string, listener: Listener) => {
          if (listeners.get(query) === listener) listeners.delete(query)
        },
      }) as unknown as MediaQueryList,
  )
})

afterEach(() => {
  setRatio(realRatio)
  vi.restoreAllMocks()
})

describe('the screen’s device pixels per CSS pixel (decision 28 of the browser preview to-do)', () => {
  it('is the window’s', () => {
    setRatio(2)

    const { result } = renderHook(() => usePixelRatio())

    expect(result.current).toBe(2)
  })

  it('follows a move to another screen or a change of the browser’s zoom', () => {
    setRatio(1)
    const { result } = renderHook(() => usePixelRatio())

    setRatio(1.5)
    act(() => {
      listeners.get('(resolution: 1dppx)')?.()
    })

    expect(result.current).toBe(1.5)
    expect([...listeners.keys()]).toEqual(['(resolution: 1.5dppx)'])
  })

  it('stops listening once nothing uses it', () => {
    setRatio(1)
    const { unmount } = renderHook(() => usePixelRatio())

    unmount()

    expect(listeners.size).toBe(0)
  })
})
