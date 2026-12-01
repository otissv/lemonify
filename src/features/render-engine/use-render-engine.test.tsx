import { renderHook, waitFor } from '@testing-library/react'
import { describe, expect, it } from 'vitest'

import { EngineStatus } from '@/features/render-engine/engine-kind'
import { useRenderEngine } from '@/features/render-engine/use-render-engine'

describe('useRenderEngine', () => {
  it('falls back to the server previews where the browser has no workers', async () => {
    expect(typeof Worker).toBe('undefined')
    const { result, unmount } = renderHook(() => useRenderEngine())
    await waitFor(() => {
      expect(result.current).toBe(EngineStatus.Server)
    })
    unmount()
  })
})
