import { act, render, screen } from '@testing-library/react'
import { useRef } from 'react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import { useOnScreen } from '@/lib/use-on-screen'

type Watch = (entries: Array<{ isIntersecting: boolean }>) => void

let watch: Watch = () => undefined
const disconnect = vi.fn()
const options = vi.fn()

beforeEach(() => {
  vi.stubGlobal(
    'IntersectionObserver',
    class {
      constructor(callback: Watch, given?: IntersectionObserverInit) {
        watch = callback
        options(given)
      }
      observe(): void {}
      disconnect = disconnect
    },
  )
})

afterEach(() => {
  vi.unstubAllGlobals()
  disconnect.mockReset()
  options.mockReset()
})

function Probe(): React.JSX.Element {
  const element = useRef<HTMLDivElement>(null)
  const onScreen = useOnScreen(element)
  return (
    <div ref={element} data-testid="probe">
      {onScreen ? 'on' : 'off'}
    </div>
  )
}

describe('useOnScreen', () => {
  it('starts off the screen', () => {
    render(<Probe />)
    expect(screen.getByTestId('probe')).toHaveTextContent('off')
  })

  it('follows the element onto and off the screen', () => {
    render(<Probe />)
    act(() => watch([{ isIntersecting: true }]))
    expect(screen.getByTestId('probe')).toHaveTextContent('on')
    act(() => watch([{ isIntersecting: false }]))
    expect(screen.getByTestId('probe')).toHaveTextContent('off')
  })

  it('counts a little beyond the screen as on it', () => {
    render(<Probe />)
    expect(options).toHaveBeenCalledWith({ rootMargin: '200px' })
  })

  it('stops watching when the element is removed', () => {
    const { unmount } = render(<Probe />)
    unmount()
    expect(disconnect).toHaveBeenCalledTimes(1)
  })
})
