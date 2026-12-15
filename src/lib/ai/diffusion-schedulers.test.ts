import { describe, expect, it } from 'vitest'

import { DdpmScheduler, UnclipScheduler } from './diffusion-schedulers'
import fixture from './diffusion-schedulers.fixture.json' with { type: 'json' }

/** diffusers works in float32; these run in float64, so they agree to about this. */
const CLOSE = 1e-4

function expectClose(
  actual: Float32Array,
  expected: number[],
  label: string,
): void {
  expect(actual.length, label).toBe(expected.length)
  for (const [index, value] of expected.entries())
    expect(
      Math.abs((actual[index] ?? Number.NaN) - value),
      `${label} [${index}]`,
    ).toBeLessThan(CLOSE * Math.max(1, Math.abs(value)))
}

const f32 = (values: number[]): Float32Array => Float32Array.from(values)

describe("the prior's UnCLIP scheduler, as diffusers' with Kandinsky 2.2's settings (AI tools decision 100)", () => {
  const scheduler = new UnclipScheduler(fixture.unclip.timesteps.length)

  it('steps from 999 down to 0 in 25 steps', () => {
    expect([...scheduler.timesteps]).toEqual(fixture.unclip.timesteps)
    expect(scheduler.initNoiseSigma).toBe(fixture.unclip.initNoiseSigma)
  })

  it("gives diffusers' previous sample for the same model output and noise, clipped to ±10, with no noise at the last step", () => {
    for (const step of fixture.unclip.steps) {
      const previous = scheduler.step(
        f32(step.model),
        step.t,
        f32(step.sample),
        step.previous ?? undefined,
        f32(step.noise),
      )
      expectClose(previous, step.prev, `t = ${step.t}`)
    }
  })

  it('refuses a step count it cannot space over the training steps', () => {
    expect(() => new UnclipScheduler(1)).toThrow(RangeError)
    expect(() => new UnclipScheduler(1001)).toThrow(RangeError)
  })
})

describe("the decoder's DDPM scheduler, as diffusers' with Kandinsky 2.2's settings (AI tools decision 103)", () => {
  const scheduler = new DdpmScheduler(fixture.ddpm.timesteps.length)

  it('steps from 981 down to 1 in 50 steps', () => {
    expect([...scheduler.timesteps]).toEqual(fixture.ddpm.timesteps)
    expect(scheduler.initNoiseSigma).toBe(fixture.ddpm.initNoiseSigma)
  })

  it("gives diffusers' previous sample for the same noise prediction and noise", () => {
    for (const step of fixture.ddpm.steps) {
      const previous = scheduler.step(
        f32(step.model),
        step.t,
        f32(step.sample),
        f32(step.noise),
      )
      expectClose(previous, step.prev, `t = ${step.t}`)
    }
  })

  it("noises the picture's latents to a timestep as diffusers does", () => {
    const { original, noise, at } = fixture.ddpm.addNoise
    for (const { t, value } of at)
      expectClose(
        scheduler.addNoise(f32(original), f32(noise), t),
        value,
        `t = ${t}`,
      )
  })

  it('refuses a step count it cannot space over the training steps', () => {
    expect(() => new DdpmScheduler(0)).toThrow(RangeError)
    expect(() => new DdpmScheduler(1001)).toThrow(RangeError)
  })

  it('refuses arrays of different lengths', () => {
    expect(() =>
      scheduler.step(
        new Float32Array(2),
        981,
        new Float32Array(3),
        new Float32Array(3),
      ),
    ).toThrow(RangeError)
  })
})
