import { renderHook } from '@testing-library/react'
import { describe, expect, it } from 'vitest'

import { useStableValue } from './use-stable-value'

describe('useStableValue', () => {
  it('keeps the same object while an equal one is given, and takes a changed one', () => {
    const first = { frame: { x: 1 }, canvas: { width: 2 } }
    const { result, rerender } = renderHook(
      ({ value }) => useStableValue(value),
      {
        initialProps: { value: first },
      },
    )

    rerender({ value: { frame: { x: 1 }, canvas: { width: 2 } } })
    expect(result.current).toBe(first)

    const moved = { frame: { x: 3 }, canvas: { width: 2 } }
    rerender({ value: moved })
    expect(result.current).toBe(moved)
  })
})

describe('useStableValue with no value', () => {
  it('gives back undefined, and a value given after it', () => {
    const { result, rerender } = renderHook(
      ({ value }: { value: { x: number } | undefined }) =>
        useStableValue(value),
      { initialProps: { value: undefined as { x: number } | undefined } },
    )
    expect(result.current).toBeUndefined()
    const first = { x: 1 }
    rerender({ value: first })
    expect(result.current).toBe(first)
    rerender({ value: { x: 1 } })
    expect(result.current).toBe(first)
    rerender({ value: undefined })
    expect(result.current).toBeUndefined()
  })
})
