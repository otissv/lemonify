import { act, renderHook } from '@testing-library/react'
import type { Node } from '@xyflow/react'
import { describe, expect, it } from 'vitest'

import { useNodeSizes } from '@/features/workflows/use-node-sizes'

const SIZE = { width: 200, height: 160 }

function built(): Node[] {
  return [
    { id: 'canvas', position: { x: 0, y: 0 }, data: {} },
    { id: 'blur', position: { x: 240, y: 0 }, data: {} },
  ]
}

describe("the diagram's measured node sizes", () => {
  it('are given to the nodes each time they are built again, so none is hidden to be measured', () => {
    const { result } = renderHook(() => useNodeSizes())

    act(() => {
      result.current.recordSizes([
        { type: 'dimensions', id: 'blur', dimensions: SIZE },
      ])
    })

    const [canvas, blur] = result.current.withSizes(built())
    expect(blur).toMatchObject({ id: 'blur', measured: SIZE })
    expect(canvas).not.toHaveProperty('measured')
  })

  it('follow a node that changes size', () => {
    const { result } = renderHook(() => useNodeSizes())
    const wider = { width: 440, height: 160 }

    for (const dimensions of [SIZE, wider])
      act(() => {
        result.current.recordSizes([
          { type: 'dimensions', id: 'blur', dimensions },
        ])
      })

    expect(result.current.withSizes(built())[1]?.measured).toEqual(wider)
  })

  it('stay as they are for changes that measure nothing new', () => {
    const { result } = renderHook(() => useNodeSizes())
    act(() => {
      result.current.recordSizes([
        { type: 'dimensions', id: 'blur', dimensions: SIZE },
      ])
    })
    const { withSizes } = result.current

    act(() => {
      result.current.recordSizes([
        { type: 'dimensions', id: 'blur', dimensions: { ...SIZE } },
        { type: 'position', id: 'blur', position: { x: 1, y: 2 } },
        { type: 'dimensions', id: 'canvas' },
      ])
    })

    expect(result.current.withSizes).toBe(withSizes)
  })
})
