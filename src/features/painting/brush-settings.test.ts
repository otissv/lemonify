import { describe, expect, it } from 'vitest'

import {
  DEFAULT_BRUSH_SETTINGS,
  DEFAULT_ERASER_SETTINGS,
  DEFAULT_SMUDGE_SETTINGS,
  storedBrushSettings,
  storedEraserSettings,
  storedSmudgeSettings,
  strokeBrush,
} from './brush-settings'

describe('brush and eraser settings', () => {
  it('are the defaults when nothing was kept', () => {
    expect(storedBrushSettings(undefined)).toEqual(DEFAULT_BRUSH_SETTINGS)
    expect(storedBrushSettings('nonsense')).toEqual(DEFAULT_BRUSH_SETTINGS)
    expect(storedEraserSettings(undefined)).toEqual(DEFAULT_ERASER_SETTINGS)
    expect(storedEraserSettings(42)).toEqual(DEFAULT_ERASER_SETTINGS)
  })

  it('give the eraser no colour', () => {
    expect(DEFAULT_ERASER_SETTINGS).not.toHaveProperty('colour')
    expect(DEFAULT_BRUSH_SETTINGS.colour).toBe('#000000')
  })

  it('keep what was stored and put the default back for anything missing or not valid', () => {
    const stored = {
      size: 64,
      colour: 'red',
      hardness: 500,
      mode: 'eraser',
      extra: true,
    }

    expect(storedBrushSettings(stored)).toEqual({
      ...DEFAULT_BRUSH_SETTINGS,
      size: 64,
    })
    expect(storedEraserSettings({ ...stored, colour: '#ff0000' })).toEqual({
      ...DEFAULT_ERASER_SETTINGS,
      size: 64,
    })
  })

  it('give the smudge a strength and a shape without opacity, flow or colour', () => {
    expect(DEFAULT_SMUDGE_SETTINGS).toEqual({
      pressure: true,
      size: 30,
      hardness: 50,
      spacing: 10,
      strength: 50,
    })
    expect(storedSmudgeSettings(undefined)).toEqual(DEFAULT_SMUDGE_SETTINGS)
    expect(
      storedSmudgeSettings({ strength: 90, opacity: 40, size: -1 }),
    ).toEqual({ ...DEFAULT_SMUDGE_SETTINGS, strength: 90 })
  })

  it("give a stroke only the tool's shape", () => {
    expect(strokeBrush({ ...DEFAULT_ERASER_SETTINGS, size: 3 })).toEqual({
      size: 3,
      hardness: DEFAULT_ERASER_SETTINGS.hardness,
      opacity: DEFAULT_ERASER_SETTINGS.opacity,
      flow: DEFAULT_ERASER_SETTINGS.flow,
      spacing: DEFAULT_ERASER_SETTINGS.spacing,
    })
  })
})
