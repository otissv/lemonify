import { describe, expect, it, vi } from 'vitest'

import { createListRefresher } from '@/features/realtime/list-refresher'

describe('createListRefresher', () => {
  it('reads the lists again', async () => {
    const invalidate = vi.fn().mockResolvedValue(undefined)

    await createListRefresher(invalidate).request()

    expect(invalidate).toHaveBeenCalledTimes(1)
  })

  it('reads once more, not many times, when asked while it is reading', async () => {
    let finish: () => void = () => undefined
    const invalidate = vi
      .fn()
      .mockImplementationOnce(
        () => new Promise<void>((resolve) => (finish = resolve)),
      )
      .mockResolvedValue(undefined)
    const refresher = createListRefresher(invalidate)

    const first = refresher.request()
    void refresher.request()
    void refresher.request()
    finish()
    await first

    expect(invalidate).toHaveBeenCalledTimes(2)
  })

  it('keeps going after a failed read', async () => {
    const invalidate = vi
      .fn()
      .mockRejectedValueOnce(new Error('offline'))
      .mockResolvedValue(undefined)
    const refresher = createListRefresher(invalidate)

    await refresher.request()
    await refresher.request()

    expect(invalidate).toHaveBeenCalledTimes(2)
  })
})
