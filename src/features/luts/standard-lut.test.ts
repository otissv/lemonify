import { describe, expect, it } from 'vitest'

import { identityLut } from '@/features/luts/lut'
import {
  STANDARD_LUT_SIZE,
  packStandardLut,
  unpackStandardLut,
} from '@/features/luts/standard-lut'

const HALF_STEP = 0.5 / 65535

describe('packed standard LUTs', () => {
  it('give back every colour to within half a 16-bit step', () => {
    const lut = identityLut(STANDARD_LUT_SIZE)

    const unpacked = unpackStandardLut(packStandardLut(lut))

    expect(unpacked).toMatchObject({ dimension: 3, size: STANDARD_LUT_SIZE })
    for (const [index, value] of unpacked.values.entries()) {
      expect(Math.abs(value - (lut.values[index] ?? -1))).toBeLessThanOrEqual(
        HALF_STEP + 1e-7,
      )
    }
  })

  it('hold colours outside 0 to 1 at its ends', () => {
    const lut = identityLut(STANDARD_LUT_SIZE)
    lut.values[0] = -0.5
    lut.values[1] = 1.5

    const { values } = unpackStandardLut(packStandardLut(lut))

    expect([values[0], values[1]]).toEqual([0, 1])
  })

  it('come out the same when packed again, so their content hash is stable', () => {
    const once = packStandardLut(identityLut(STANDARD_LUT_SIZE))

    expect(packStandardLut(unpackStandardLut(once))).toEqual(once)
  })

  it('refuse bytes of the wrong length', () => {
    expect(() => unpackStandardLut(new Uint8Array(10))).toThrow('standard LUT')
  })

  it('pack only 3D LUTs of the standard size on the unit domain', () => {
    expect(() => packStandardLut(identityLut(2))).toThrow('standard LUT')
  })
})
