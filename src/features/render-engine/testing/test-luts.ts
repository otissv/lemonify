import { identityLut } from '../../luts/lut.ts'
import type { Lut, Triple } from '../../luts/lut.ts'

/** A 3D LUT whose colours are `map` of the grid's, so it bends every channel by the others. */
function cube(
  size: number,
  map: (red: number, green: number, blue: number) => Triple,
): Lut {
  const lut = identityLut(size)
  for (let at = 0; at < lut.values.length; at += 3) {
    const [red = 0, green = 0, blue = 0] = lut.values.subarray(at, at + 3)
    lut.values.set(map(red, green, blue), at)
  }
  return lut
}

function curves(size: number): Lut {
  const values = new Float32Array(size * 3)
  for (let index = 0; index < size; index += 1) {
    const share = index / (size - 1)
    values.set([share ** 2, Math.sqrt(share), 1 - share], index * 3)
  }
  return {
    dimension: 1,
    size,
    domainMin: [0, 0, 0],
    domainMax: [1, 1, 1],
    values,
  }
}

/** The LUTs the parity checks look colours up in, named as a test picture is, on the server and in the browser. */
export const TEST_LUTS = {
  twisted: cube(5, (r, g, b) => [g * g, 1 - b, (r + b) / 2]),
  /** A domain narrower than a colour, and values past it, so both ends are held. */
  narrow: {
    ...cube(4, (r, g, b) => [r * 1.4 - 0.2, g * g, Math.sqrt(b)]),
    domainMin: [0.1, 0.2, 0] as Triple,
    domainMax: [0.8, 0.9, 1] as Triple,
  },
  curves: curves(9),
} satisfies Record<string, Lut>

export type TestLutName = keyof typeof TEST_LUTS

export function testLut(name: string): Lut {
  for (const [known, lut] of Object.entries(TEST_LUTS))
    if (known === name) return lut
  throw new Error(`${name} is not a test LUT.`)
}
