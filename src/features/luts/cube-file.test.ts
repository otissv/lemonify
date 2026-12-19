import { describe, expect, it } from 'vitest'

import { parseCube, writeCube } from '@/features/luts/cube-file'
import { LutFileError, identityLut } from '@/features/luts/lut'

const TWO = [
  '0 0 0',
  '1 0 0',
  '0 1 0',
  '1 1 0',
  '0 0 1',
  '1 0 1',
  '0 1 1',
  '1 1 1',
]

function cube(...lines: string[]): string {
  return lines.join('\n')
}

describe('parseCube', () => {
  it('reads a 3D LUT with comments, a title, blank lines and CRLF', () => {
    const text = [
      '# made by hand',
      'TITLE "Identity"',
      '',
      'LUT_3D_SIZE 2',
      ...TWO,
      '',
    ].join('\r\n')
    expect(parseCube(text)).toEqual(identityLut(2))
  })

  it('reads a 1D LUT with its domain', () => {
    const lut = parseCube(
      cube(
        'LUT_1D_SIZE 2',
        'DOMAIN_MIN -0.5 0 0',
        'DOMAIN_MAX 1.5 1 1',
        '0 0 0',
        '1e0 .5 1.0',
      ),
    )
    expect(lut.dimension).toBe(1)
    expect(lut.domainMin).toEqual([-0.5, 0, 0])
    expect(lut.domainMax).toEqual([1.5, 1, 1])
    expect([...lut.values]).toEqual([0, 0, 0, 1, 0.5, 1])
  })

  it("reads Resolve's input range", () => {
    const lut = parseCube(
      cube('LUT_3D_SIZE 2', 'LUT_3D_INPUT_RANGE 0 2', ...TWO),
    )
    expect(lut.domainMax).toEqual([2, 2, 2])
  })

  it.each([
    ['no size', cube(...TWO), 'LUT_3D_SIZE or LUT_1D_SIZE'],
    ['nothing at all', '', 'LUT_3D_SIZE or LUT_1D_SIZE'],
    ['too few colours', cube('LUT_3D_SIZE 3', ...TWO), 'should have 27'],
    ['too many colours', cube('LUT_1D_SIZE 2', ...TWO), 'should have 2'],
    ['a size too large', cube('LUT_3D_SIZE 1000'), 'between 2 and 129'],
    ['a word as a value', cube('LUT_1D_SIZE 2', '0 0 red'), 'Line 2'],
    ['two values', cube('LUT_1D_SIZE 2', '0 0'), 'Line 2'],
    ['two sizes', cube('LUT_1D_SIZE 2', 'LUT_3D_SIZE 2'), 'Line 2'],
    ['an unknown keyword', cube('LUT_4D_SIZE 2'), 'Line 1'],
    [
      'an inverted domain',
      cube('LUT_3D_SIZE 2', 'DOMAIN_MAX 0 0 0', ...TWO),
      'domain',
    ],
    ['binary content', '\x00\x01PNG', 'Line 1'],
  ])('refuses %s', (_name, text, message) => {
    expect(() => parseCube(text)).toThrow(LutFileError)
    expect(() => parseCube(text)).toThrow(message)
  })
})

describe('writeCube', () => {
  it('writes text that reads back as the same LUT', () => {
    const lut = identityLut(5)
    expect(parseCube(writeCube(lut, 'A "title"'))).toEqual(lut)
  })

  it('writes a domain other than 0 to 1, and a 1D size', () => {
    const lut = parseCube(
      cube('LUT_1D_SIZE 2', 'DOMAIN_MAX 2 2 2', '0 0 0', '1 1 1'),
    )
    const text = writeCube(lut, 'curve')
    expect(text).toContain('DOMAIN_MAX 2.000000 2.000000 2.000000')
    expect(parseCube(text)).toEqual(lut)
  })
})
