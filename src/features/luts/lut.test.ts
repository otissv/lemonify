import { describe, expect, it } from 'vitest'

import {
  LutFileError,
  checkedLut,
  decodeLut,
  encodeLut,
  identityLut,
} from '@/features/luts/lut'

describe('checkedLut', () => {
  it('accepts a 3D LUT with size cubed triples', () => {
    expect(identityLut(2).values).toHaveLength(24)
  })

  it('refuses a number of values that does not fit the size', () => {
    const lut = identityLut(2)
    expect(() => checkedLut({ ...lut, size: 3 })).toThrow(LutFileError)
  })

  it('refuses a size outside the limits', () => {
    const lut = identityLut(2)
    expect(() => checkedLut({ ...lut, size: 1 })).toThrow('between 2 and 129')
    expect(() => checkedLut({ ...lut, size: 130 })).toThrow('between 2 and 129')
    expect(() => checkedLut({ ...lut, dimension: 1, size: 65537 })).toThrow(
      'between 2 and 65536',
    )
  })

  it('refuses a domain whose minimum is not below its maximum', () => {
    const lut = identityLut(2)
    expect(() => checkedLut({ ...lut, domainMin: [0, 1, 0] })).toThrow('domain')
    expect(() => checkedLut({ ...lut, domainMax: [1, Number.NaN, 1] })).toThrow(
      'domain',
    )
  })

  it('refuses a value that is not finite', () => {
    const lut = identityLut(2)
    const values = lut.values.slice()
    values[5] = Number.POSITIVE_INFINITY
    expect(() => checkedLut({ ...lut, values })).toThrow(LutFileError)
  })
})

describe('encodeLut and decodeLut', () => {
  it('keeps a LUT exactly', () => {
    const lut = { ...identityLut(3), domainMax: [2, 2, 2] as const }
    expect(decodeLut(encodeLut(lut))).toEqual(lut)
  })

  it('reads a slice of a larger buffer', () => {
    const bytes = encodeLut(identityLut(2))
    const padded = new Uint8Array(bytes.length + 3)
    padded.set(bytes, 3)
    expect(decodeLut(padded.subarray(3))).toEqual(identityLut(2))
  })

  it('refuses bytes that are not a stored LUT', () => {
    const bytes = encodeLut(identityLut(2))
    expect(() => decodeLut(bytes.subarray(0, bytes.length - 4))).toThrow(
      LutFileError,
    )
    expect(() => decodeLut(new Uint8Array(8))).toThrow(LutFileError)
  })
})
