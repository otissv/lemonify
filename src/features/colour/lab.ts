type Triple = readonly [number, number, number]

/** libvips' sRGB to XYZ, as its colourspace conversion has it, to four places. */
const TO_XYZ = [
  [0.4124, 0.3576, 0.1805],
  [0.2126, 0.7152, 0.0722],
  [0.0193, 0.1192, 0.9505],
] as const

const FROM_XYZ = [
  [3.240625477, -1.537207972, -0.4986285987],
  [-0.9689307147, 1.875756061, 0.04151752384],
  [0.05571012045, -0.2040210506, 1.056995942],
] as const

/** The D65 white libvips' Lab is relative to. */
const WHITE = [95.047, 100, 108.883] as const

const LAB_KNEE = 0.008856
const LAB_SLOPE = 7.787
const LAB_OFFSET = 16 / 116
const XYZ_SCALE = 100
const L_SCALE = 116
const L_OFFSET = 16
const A_SCALE = 500
const B_SCALE = 200

function labCurve(share: number): number {
  return share > LAB_KNEE ? Math.cbrt(share) : LAB_SLOPE * share + LAB_OFFSET
}

function labUncurve(value: number): number {
  const share = value ** 3
  return share > LAB_KNEE ? share : (value - LAB_OFFSET) / LAB_SLOPE
}

function dot(row: Triple, x: number, y: number, z: number): number {
  return row[0] * x + row[1] * y + row[2] * z
}

/** The luminance of linear sRGB light: libvips' grey. */
export function luminance(red: number, green: number, blue: number): number {
  return dot(TO_XYZ[1], red, green, blue)
}

/** Linear sRGB light, 0 to 1, as CIE Lab, D65, as libvips converts it. */
export function lightToLab(
  red: number,
  green: number,
  blue: number,
): [number, number, number] {
  const [toX, toY, toZ] = TO_XYZ
  const fx = labCurve((XYZ_SCALE * dot(toX, red, green, blue)) / WHITE[0])
  const fy = labCurve((XYZ_SCALE * dot(toY, red, green, blue)) / WHITE[1])
  const fz = labCurve((XYZ_SCALE * dot(toZ, red, green, blue)) / WHITE[2])
  return [L_SCALE * fy - L_OFFSET, A_SCALE * (fx - fy), B_SCALE * (fy - fz)]
}

/** CIE Lab, D65, as linear sRGB light, as libvips converts it; outside 0 to 1 for a colour sRGB does not hold. */
export function labToLight(
  lightness: number,
  a: number,
  b: number,
): [number, number, number] {
  const fy = (lightness + L_OFFSET) / L_SCALE
  const x = (WHITE[0] * labUncurve(fy + a / A_SCALE)) / XYZ_SCALE
  const y = (WHITE[1] * labUncurve(fy)) / XYZ_SCALE
  const z = (WHITE[2] * labUncurve(fy - b / B_SCALE)) / XYZ_SCALE
  const [toRed, toGreen, toBlue] = FROM_XYZ
  return [dot(toRed, x, y, z), dot(toGreen, x, y, z), dot(toBlue, x, y, z)]
}
