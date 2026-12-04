import { describe, expect, it } from 'vitest'

import { framesFrom, strokeStats, worstSecondFps } from './fps-stats.ts'

describe('framesFrom', () => {
  it('counts draws less than the join time apart as one frame', () => {
    expect(framesFrom([0, 1, 3, 20, 21, 40], 4)).toEqual([0, 20, 40])
  })

  it('compares each draw with the last frame, so a run of close draws stays one frame', () => {
    expect(framesFrom([0, 3, 6, 9], 4)).toEqual([0, 6])
  })

  it('gives no frames for no draws', () => {
    expect(framesFrom([], 4)).toEqual([])
  })
})

describe('strokeStats', () => {
  it('measures the frames during the stroke and the settle after it', () => {
    const stats = strokeStats({
      frames: [5, 100, 120, 160, 1100, 1250],
      start: 100,
      end: 1100,
    })
    expect(stats).toEqual({
      strokeMs: 1000,
      fps: 4,
      medianGapMs: 40,
      maxGapMs: 940,
      settleMs: 150,
    })
  })

  it('reports no gaps and no settle when nothing was drawn', () => {
    expect(strokeStats({ frames: [], start: 0, end: 2000 })).toEqual({
      strokeMs: 2000,
      fps: 0,
      medianGapMs: 0,
      maxGapMs: 0,
      settleMs: null,
    })
  })
})

describe('worstSecondFps', () => {
  function everyTenMs(from: number, to: number): number[] {
    const times: number[] = []
    for (let time = from; time < to; time += 10) times.push(time)
    return times
  }

  it('gives the fewest frames shown in any second of the drag', () => {
    const frames = [...everyTenMs(0, 1000), ...everyTenMs(1500, 3000)]
    expect(worstSecondFps({ frames, start: 0, end: 3000 })).toBe(50)
  })

  it('gives the whole drag’s rate when the drag is shorter than a second', () => {
    expect(
      worstSecondFps({ frames: everyTenMs(0, 500), start: 0, end: 500 }),
    ).toBe(100)
  })

  it('gives none when nothing was drawn', () => {
    expect(worstSecondFps({ frames: [], start: 0, end: 3000 })).toBe(0)
  })
})
