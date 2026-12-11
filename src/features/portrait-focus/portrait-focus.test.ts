import { describe, expect, it } from 'vitest'

import {
  DEFAULT_PORTRAIT_FOCUS_SETTINGS,
  PORTRAIT_FOCUS_LEVELS,
  PortraitDepthSchema,
  PortraitFocusSettingsSchema,
  blurLevelOf,
  levelSigmas,
  mixBlurLevels,
  portraitFocusSummary,
} from '@/features/portrait-focus/portrait-focus'

const KEY = 'a'.repeat(64)

describe('Portrait focus settings', () => {
  it('starts focused on what is nearest, with a narrow sharp band', () => {
    expect(
      PortraitFocusSettingsSchema.parse(DEFAULT_PORTRAIT_FOCUS_SETTINGS),
    ).toEqual(DEFAULT_PORTRAIT_FOCUS_SETTINGS)
    expect(DEFAULT_PORTRAIT_FOCUS_SETTINGS.focus).toBe(1)
  })

  it.each([
    { focus: -0.1 },
    { focus: 1.1 },
    { strength: -1 },
    { strength: 101 },
    { depthOfField: 1.5 },
  ])('refuses %o', (change) => {
    const parsed = PortraitFocusSettingsSchema.safeParse({
      ...DEFAULT_PORTRAIT_FOCUS_SETTINGS,
      ...change,
    })
    expect(parsed.success).toBe(false)
  })

  it('keeps a saved depth with the key of the picture it was worked out from', () => {
    expect(
      PortraitDepthSchema.safeParse({ sourceId: 's', from: KEY }).success,
    ).toBe(true)
    expect(
      PortraitDepthSchema.safeParse({ sourceId: 's', from: 'x' }).success,
    ).toBe(false)
  })
})

describe('The line under the step', () => {
  it('says its focus, blur strength and depth of field', () => {
    expect(
      portraitFocusSummary({ focus: 0.5, strength: 40, depthOfField: 0.15 }),
    ).toBe('Focus 50% · Blur 40 · Depth of field 15%')
  })
})

describe('How much each depth is blurred', () => {
  const settings = { focus: 0.5, strength: 50, depthOfField: 0.2 }

  it('leaves the band around the focus sharp', () => {
    expect(blurLevelOf(0.5, settings)).toBe(0)
    expect(blurLevelOf(0.6, settings)).toBe(0)
    expect(blurLevelOf(0.4, settings)).toBe(0)
  })

  it('blurs more the farther a depth is from the band, up to the strongest level', () => {
    const near = blurLevelOf(0.7, settings)
    const far = blurLevelOf(1, settings)
    expect(near).toBeGreaterThan(0)
    expect(far).toBeGreaterThan(near)
    expect(far).toBe(1)
    expect(blurLevelOf(0, settings)).toBe(1)
  })

  it('blurs nothing when the band covers every depth', () => {
    expect(blurLevelOf(0, { ...settings, depthOfField: 1 })).toBe(0)
  })
})

describe('The blur levels', () => {
  it('go from sharp to the strength asked, scaled to the picture', () => {
    const sigmas = levelSigmas(1000, 100)
    expect(sigmas).toHaveLength(PORTRAIT_FOCUS_LEVELS)
    expect(sigmas[0]).toBe(0)
    expect(sigmas.at(-1)).toBeCloseTo(20)
    expect(levelSigmas(2000, 100).at(-1)).toBeCloseTo(40)
    expect(levelSigmas(1000, 50).at(-1)).toBeCloseTo(10)
  })

  it('are all sharp at no strength', () => {
    expect(levelSigmas(1000, 0).every((sigma) => sigma === 0)).toBe(true)
  })
})

describe('Mixing the blur levels by depth', () => {
  const settings = { focus: 1, strength: 100, depthOfField: 0 }
  const levels = Array.from(
    { length: PORTRAIT_FOCUS_LEVELS },
    (_, index) => new Uint8Array([index * 10, index * 10, index * 10, 255]),
  )

  it('takes the sharp picture where the depth is in focus', () => {
    const mixed = mixBlurLevels(levels, new Uint8Array([255]), settings)
    expect([...mixed]).toEqual([0, 0, 0, 255])
  })

  it('takes the most blurred picture farthest from the focus', () => {
    const mixed = mixBlurLevels(levels, new Uint8Array([0]), settings)
    const last = (PORTRAIT_FOCUS_LEVELS - 1) * 10
    expect([...mixed]).toEqual([last, last, last, 255])
  })

  it('blends the two levels around a depth between them', () => {
    const depth = Math.round(255 * (1 - 0.5 / (PORTRAIT_FOCUS_LEVELS - 1)))
    const mixed = mixBlurLevels(levels, new Uint8Array([depth]), settings)
    expect(mixed[0]).toBeGreaterThan(0)
    expect(mixed[0]).toBeLessThan(10)
  })

  it('refuses levels and a depth of different sizes', () => {
    expect(() =>
      mixBlurLevels(levels, new Uint8Array([0, 0]), settings),
    ).toThrow(RangeError)
  })
})
