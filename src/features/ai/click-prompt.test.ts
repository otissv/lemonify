// @vitest-environment node
import { describe, expect, it } from 'vitest'

import {
  ClickPromptSchema,
  MAX_CLICK_POINTS,
  NOTHING_TO_SELECT,
  promptFits,
  shiftedPrompt,
} from './click-prompt.ts'

const ADD = { x: 10, y: 20, include: true }
const LEAVE_OUT = { x: 30, y: 40, include: false }
const BOX = { left: 5, top: 6, width: 50, height: 60 }

describe('a Click to select prompt (AI tools decision 15)', () => {
  it('takes points that add, points that leave out and a box, together', () => {
    const prompt = ClickPromptSchema.parse({
      points: [ADD, LEAVE_OUT],
      box: BOX,
    })
    expect(prompt).toEqual({ points: [ADD, LEAVE_OUT], box: BOX })
  })

  it('takes a box on its own', () => {
    expect(ClickPromptSchema.parse({ box: BOX })).toEqual({
      points: [],
      box: BOX,
    })
  })

  it('refuses a prompt that says nowhere the object is', () => {
    for (const prompt of [{}, { points: [] }, { points: [LEAVE_OUT] }]) {
      const parsed = ClickPromptSchema.safeParse(prompt)
      expect(parsed.success).toBe(false)
      expect(parsed.error?.issues[0]?.message).toBe(NOTHING_TO_SELECT)
    }
  })

  it('refuses endless coordinates, an empty box and unknown fields', () => {
    for (const prompt of [
      { points: [{ ...ADD, y: Number.POSITIVE_INFINITY }] },
      { box: { ...BOX, width: 0 } },
      { points: [{ ...ADD, label: 1 }] },
      { points: [ADD], extra: true },
    ])
      expect(ClickPromptSchema.safeParse(prompt).success).toBe(false)
  })

  it(`refuses more than ${MAX_CLICK_POINTS} points, naming the limit`, () => {
    const parsed = ClickPromptSchema.safeParse({
      points: Array(MAX_CLICK_POINTS + 1).fill(ADD),
    })
    expect(parsed.error?.issues[0]?.message).toContain(String(MAX_CLICK_POINTS))
  })

  it('takes negative coordinates, which a layer has left of or above its image', () => {
    expect(
      ClickPromptSchema.parse({ points: [{ ...ADD, x: -4 }] }).points[0]?.x,
    ).toBe(-4)
  })

  it('says whether the points and the box lie on the picture', () => {
    const prompt = ClickPromptSchema.parse({ points: [ADD], box: BOX })
    expect(promptFits(prompt, 55, 66)).toBe(true)
    expect(promptFits(prompt, 54, 66)).toBe(false)
    expect(promptFits(prompt, 55, 65)).toBe(false)
    expect(promptFits(ClickPromptSchema.parse({ points: [ADD] }), 9, 100)).toBe(
      false,
    )
  })

  it("moves the points and the box, as from a layer's coordinates to its pixels, and finds what then falls off", () => {
    const prompt = ClickPromptSchema.parse({ points: [ADD], box: BOX })
    const moved = shiftedPrompt(prompt, { x: -5, y: -6 })
    expect(moved).toEqual({
      points: [{ x: 5, y: 14, include: true }],
      box: { left: 0, top: 0, width: 50, height: 60 },
    })
    expect(promptFits(moved, 50, 60)).toBe(true)
    expect(promptFits(shiftedPrompt(prompt, { x: -6, y: 0 }), 100, 100)).toBe(
      false,
    )
    expect(
      shiftedPrompt(ClickPromptSchema.parse({ points: [ADD] }), { x: 1, y: 1 }),
    ).toEqual({
      points: [{ x: 11, y: 21, include: true }],
    })
  })
})
