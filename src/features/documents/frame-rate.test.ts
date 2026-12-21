import { describe, expect, it } from 'vitest'

import { FrameRateMeter } from '@/features/documents/frame-rate'

describe('FrameRateMeter', () => {
  it('counts the frames shown in the last second', () => {
    const meter = new FrameRateMeter()
    for (const time of [0, 100, 200, 900]) meter.record(time)

    expect(meter.rate(950)).toBe(4)
  })

  it('drops frames older than a second', () => {
    const meter = new FrameRateMeter()
    for (const time of [0, 100, 200, 900]) meter.record(time)

    expect(meter.rate(1150)).toBe(2)
    expect(meter.rate(2000)).toBe(0)
  })

  it('gives no rate before any frame', () => {
    expect(new FrameRateMeter().rate(500)).toBe(0)
  })
})
