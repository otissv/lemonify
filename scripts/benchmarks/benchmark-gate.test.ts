import { describe, expect, it } from 'vitest'

import { checkGate, minimumFps } from './benchmark-gate.ts'

const STROKE = {
  strokeMs: 2700,
  fps: 60,
  medianGapMs: 16,
  maxGapMs: 20,
  settleMs: 40,
}
const DRAG = { ...STROKE, strokeMs: 30000, worstSecondFps: 59 }

describe('minimumFps', () => {
  it('asks for 95% of the screen’s own frame rate', () => {
    expect(minimumFps(120)).toBe(114)
    expect(minimumFps(62)).toBe(58.9)
  })
})

describe('checkGate', () => {
  const DRAGS = { spread: DRAG, scribble: DRAG }

  it('passes when every stroke and both drags, with their worst seconds, keep up with the screen', () => {
    expect(
      checkGate({ animationFps: 62, strokes: [STROKE, STROKE], drags: DRAGS }),
    ).toEqual({
      minimumFps: 58.9,
      failures: [],
    })
  })

  it('names each stroke that falls below the gate', () => {
    const gate = checkGate({
      animationFps: 62,
      strokes: [STROKE, { ...STROKE, fps: 35.6 }, { ...STROKE, fps: 12 }],
      drags: DRAGS,
    })
    expect(gate.failures).toEqual(['stroke 2: 35.6 fps', 'stroke 3: 12 fps'])
  })

  it('fails a drag on its whole rate and on its worst second apart', () => {
    const gate = checkGate({
      animationFps: 62,
      strokes: [STROKE],
      drags: { ...DRAGS, spread: { ...DRAG, fps: 59.5, worstSecondFps: 8 } },
    })
    expect(gate.failures).toEqual(['spread drag, worst second: 8 fps'])

    const slow = checkGate({
      animationFps: 62,
      strokes: [STROKE],
      drags: { ...DRAGS, spread: { ...DRAG, fps: 20, worstSecondFps: 8 } },
    })
    expect(slow.failures).toEqual([
      'spread drag: 20 fps',
      'spread drag, worst second: 8 fps',
    ])
  })

  it('fails a scribble that slows down, even when the spread drag keeps up', () => {
    const gate = checkGate({
      animationFps: 62,
      strokes: [STROKE],
      drags: { ...DRAGS, scribble: { ...DRAG, fps: 29.6, worstSecondFps: 17 } },
    })
    expect(gate.failures).toEqual([
      'scribble drag: 29.6 fps',
      'scribble drag, worst second: 17 fps',
    ])
  })
})
