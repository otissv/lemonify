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
