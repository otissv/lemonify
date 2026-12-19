import {
  LutFileError,
  checkLutSize,
  checkedLut,
  entryCount,
} from '@/features/luts/lut'
import type { Lut, LutDimension, Triple } from '@/features/luts/lut'

const NUMBER = /^[-+]?(\d+(\.\d*)?|\.\d+)([eE][-+]?\d+)?$/
const DECIMALS = 6
const NO_SIZE =
  'A cube LUT names LUT_3D_SIZE or LUT_1D_SIZE before its colours.'

interface Reading {
  dimension?: LutDimension
  size?: number
  domainMin: Triple
  domainMax: Triple
  values: number[]
}

function badLine(line: number): LutFileError {
  return new LutFileError(`Line ${line} of the cube LUT could not be read.`)
}

function numbers(
  words: ReadonlyArray<string>,
  count: number,
  line: number,
): number[] {
  if (words.length !== count) throw badLine(line)
  const read: number[] = []
  for (const word of words) {
    if (!NUMBER.test(word)) throw badLine(line)
    read.push(Number(word))
  }
  return read
}

function triple(words: ReadonlyArray<string>, line: number): Triple {
  const [red = 0, green = 0, blue = 0] = numbers(words, 3, line)
  return [red, green, blue]
}

function setSize(
  reading: Reading,
  dimension: LutDimension,
  words: ReadonlyArray<string>,
  line: number,
): void {
  if (reading.dimension !== undefined) throw badLine(line)
  const [size = 0] = numbers(words, 1, line)
  checkLutSize(dimension, size)
  reading.dimension = dimension
  reading.size = size
}

function inputRange(
  reading: Reading,
  words: ReadonlyArray<string>,
  line: number,
): void {
  const [low = 0, high = 0] = numbers(words, 2, line)
  reading.domainMin = [low, low, low]
  reading.domainMax = [high, high, high]
}

function readColour(
  reading: Reading,
  words: ReadonlyArray<string>,
  line: number,
): void {
  if (reading.dimension === undefined || reading.size === undefined) {
    throw new LutFileError(NO_SIZE)
  }
  const expected = entryCount(reading.dimension, reading.size)
  if (reading.values.length >= expected * 3) {
    throw new LutFileError(
      `The LUT should have ${expected} colours, but has more.`,
    )
  }
  reading.values.push(...numbers(words, 3, line))
}

function readLine(reading: Reading, text: string, line: number): void {
  const [first = '', ...rest] = text.split(/\s+/)
  switch (first) {
    case 'TITLE':
      return
    case 'LUT_3D_SIZE':
      setSize(reading, 3, rest, line)
      return
    case 'LUT_1D_SIZE':
      setSize(reading, 1, rest, line)
      return
    case 'DOMAIN_MIN':
      reading.domainMin = triple(rest, line)
      return
    case 'DOMAIN_MAX':
      reading.domainMax = triple(rest, line)
      return
    case 'LUT_3D_INPUT_RANGE':
    case 'LUT_1D_INPUT_RANGE':
      inputRange(reading, rest, line)
      return
    default:
      if (!NUMBER.test(first)) throw badLine(line)
      readColour(reading, [first, ...rest], line)
  }
}

/** A LUT from the text of a cube file, 1D or 3D. */
export function parseCube(text: string): Lut {
  const reading: Reading = {
    domainMin: [0, 0, 0],
    domainMax: [1, 1, 1],
    values: [],
  }
  for (const [index, raw] of text.split('\n').entries()) {
    const line = raw.trim()
    if (line === '' || line.startsWith('#')) continue
    readLine(reading, line, index + 1)
  }
  const { dimension, size } = reading
  if (dimension === undefined || size === undefined) {
    throw new LutFileError(NO_SIZE)
  }
  return checkedLut({
    dimension,
    size,
    domainMin: reading.domainMin,
    domainMax: reading.domainMax,
    values: Float32Array.from(reading.values),
  })
}

function written(values: Iterable<number>): string {
  const words: string[] = []
  for (const value of values) words.push(value.toFixed(DECIMALS))
  return words.join(' ')
}

/** The LUT as the text of a cube file, its values to six decimal places, with each comment on a line of its own above it. */
export function writeCube(
  lut: Lut,
  title: string,
  comments: ReadonlyArray<string> = [],
): string {
  const lines = [
    ...comments.map((comment) => `# ${comment}`),
    `TITLE "${title.replaceAll(/["\r\n]/g, "'")}"`,
    `LUT_${lut.dimension}D_SIZE ${lut.size}`,
    `DOMAIN_MIN ${written(lut.domainMin)}`,
    `DOMAIN_MAX ${written(lut.domainMax)}`,
  ]
  for (let at = 0; at < lut.values.length; at += 3) {
    lines.push(written(lut.values.subarray(at, at + 3)))
  }
  return `${lines.join('\n')}\n`
}
