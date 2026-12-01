import { describe, expect, it } from 'vitest'

import {
  OpFieldKind,
  SHARP_OP_GROUPS,
  opFieldSliderRange,
  opLabel,
  sharpOpFields,
  missingSharpOptions,
  sharpOptionProblems,
} from '@/features/workflows/sharp-op-fields'
import type { OpField } from '@/features/workflows/sharp-op-fields'
import { SHARP_OP_NAMES } from '@/lib/images/sharp/ops'

const US_SPELLINGS = ['grayscale', 'pipelineColorspace', 'toColorspace']

describe('SHARP_OP_GROUPS', () => {
  it('lists every Sharp op once, leaving out the US spelling of an op', () => {
    const grouped = SHARP_OP_GROUPS.flatMap(({ ops }) => ops)
    const withoutAliases = SHARP_OP_NAMES.filter(
      (name) => !US_SPELLINGS.includes(name),
    )

    expect([...grouped].sort()).toEqual([...withoutAliases].sort())
  })

  it('offers each alias pair under its UK spelling only', () => {
    const grouped = SHARP_OP_GROUPS.flatMap(({ ops }) => ops)

    expect(grouped).toEqual(
      expect.arrayContaining([
        'greyscale',
        'pipelineColourspace',
        'toColourspace',
      ]),
    )
    for (const name of US_SPELLINGS) expect(grouped).not.toContain(name)
  })
})

describe('opLabel', () => {
  it.each([
    ['resize', 'Resize'],
    ['autoOrient', 'Auto orient'],
    ['toColourspace', 'To colourspace'],
  ])('labels %s as %s', (op, label) => {
    expect(opLabel(op)).toBe(label)
  })
})

describe('sharpOpFields', () => {
  it('describes every option of an op except the op name', () => {
    const fields = sharpOpFields('resize')

    expect(fields.map(({ name }) => name)).not.toContain('op')
    expect(fields.find(({ name }) => name === 'width')).toMatchObject({
      kind: OpFieldKind.Integer,
      label: 'Width',
      min: 1,
    })
    expect(fields.find(({ name }) => name === 'fit')).toMatchObject({
      kind: OpFieldKind.Enum,
      choices: ['contain', 'cover', 'fill', 'inside', 'outside'],
    })
    expect(
      fields.find(({ name }) => name === 'withoutEnlargement'),
    ).toMatchObject({ kind: OpFieldKind.Boolean, label: 'Without enlargement' })
  })

  it('keeps number limits', () => {
    expect(
      sharpOpFields('jpeg').find(({ name }) => name === 'quality'),
    ).toMatchObject({ kind: OpFieldKind.Integer, min: 1, max: 100 })
  })

  it('gives bounded numbers a slider range and step, and other fields none', () => {
    const field = (op: string, name: string): OpField => {
      const found = sharpOpFields(op).find((each) => each.name === name)
      if (found === undefined) throw new Error(`no field ${op}.${name}`)
      return found
    }

    expect(opFieldSliderRange(field('jpeg', 'quality'))).toEqual({
      min: 1,
      max: 100,
      step: 1,
    })
    expect(opFieldSliderRange(field('resize', 'width'))).toBeUndefined()
    expect(opFieldSliderRange(field('opacity', 'percent'))).toMatchObject({
      step: 0.1,
    })
    expect(opFieldSliderRange(field('jpeg', 'progressive'))).toBeUndefined()
  })

  it('picks a position on a grid, not as typed JSON', () => {
    expect(
      sharpOpFields('resize').find(({ name }) => name === 'position'),
    ).toMatchObject({ kind: OpFieldKind.Position })
  })

  it('edits colours with the colour control, with no help text: the control speaks for itself', () => {
    const background = sharpOpFields('resize').find(
      ({ name }) => name === 'background',
    )
    const tint = sharpOpFields('tint').find(({ name }) => name === 'colour')

    expect(background).toMatchObject({ kind: OpFieldKind.Colour })
    expect(tint).toMatchObject({ kind: OpFieldKind.Colour, required: true })
    expect(background).not.toHaveProperty('description')
    expect(tint).not.toHaveProperty('description')
  })

  it('edits matrices in a grid', () => {
    const matrix = (op: string, name: string): unknown =>
      sharpOpFields(op).find((field) => field.name === name)

    expect(matrix('affine', 'matrix')).toMatchObject({
      kind: OpFieldKind.Matrix,
      matrix: { kind: 'fixed', size: 2 },
    })
    expect(matrix('recomb', 'matrix')).toMatchObject({
      kind: OpFieldKind.Matrix,
      matrix: { kind: 'choice', sizes: [3, 4] },
    })
    expect(matrix('convolve', 'kernel')).toMatchObject({
      kind: OpFieldKind.Matrix,
      matrix: { kind: 'kernel' },
    })
  })

  it('chooses other images with the image chooser', () => {
    const kind = (op: string, name: string): unknown =>
      sharpOpFields(op).find((field) => field.name === name)?.kind

    expect(kind('boolean', 'operand')).toBe(OpFieldKind.Image)
    expect(kind('joinChannel', 'images')).toBe(OpFieldKind.Images)
  })

  it('marks required options', () => {
    const images = sharpOpFields('composite').find(
      ({ name }) => name === 'images',
    )

    expect(images).toMatchObject({ required: true })
  })
})

describe('sharpOptionProblems', () => {
  it('accepts valid options', () => {
    expect(sharpOptionProblems('resize', { width: 800 })).toEqual({})
    expect(sharpOptionProblems('sharpen', {})).toEqual({})
  })

  it('reports problems against the option they belong to', () => {
    const problems = sharpOptionProblems('resize', { width: 0, fit: 'squash' })

    expect(Object.keys(problems).sort()).toEqual(['fit', 'width'])
  })

  it('leaves options that are not filled in yet to missingSharpOptions', () => {
    expect(sharpOptionProblems('extract', {})).toEqual({})
    expect(sharpOptionProblems('toFormat', {})).toEqual({})
  })

  it.each(SHARP_OP_NAMES)('shows no problems on a new %s step', (op) => {
    expect(sharpOptionProblems(op, {})).toEqual({})
  })

  it('explains a number that is too small in plain words', () => {
    expect(sharpOptionProblems('resize', { width: 0 })).toEqual({
      width: 'Must be greater than 0.',
    })
    expect(sharpOptionProblems('resize', { width: 1.5 })).toEqual({
      width: 'Must be a whole number.',
    })
  })

  it('explains a choice that is not offered', () => {
    expect(sharpOptionProblems('resize', { fit: 'squash' })).toEqual({
      fit: 'Choose one of the listed options.',
    })
  })

  it('never shows the schema library’s raw messages', () => {
    const problems = {
      ...sharpOptionProblems('affine', { matrix: 'x' }),
      ...sharpOptionProblems('composite', { images: 'x' }),
      ...sharpOptionProblems('withExif', { exif: 3 }),
    }

    expect(Object.keys(problems).length).toBeGreaterThan(0)
    for (const message of Object.values(problems)) {
      expect(message).not.toMatch(/invalid input|expected|received/i)
    }
  })
})

describe('missingSharpOptions', () => {
  it('lists the required options that are not filled in', () => {
    expect(missingSharpOptions('extract', { left: 0 })).toEqual([
      'top',
      'width',
      'height',
    ])
  })

  it('is empty when nothing is required', () => {
    expect(missingSharpOptions('sharpen', {})).toEqual([])
  })
})

describe('the scale and opacity tools', () => {
  it('ask for a percentage, which scale can also give for the height', () => {
    expect(
      sharpOpFields('scale').map(({ name, kind, required }) => [
        name,
        kind,
        required,
      ]),
    ).toEqual([
      ['percent', OpFieldKind.Number, true],
      ['verticalPercent', OpFieldKind.Number, false],
    ])
    expect(
      sharpOpFields('opacity').map(({ name, kind, required }) => [
        name,
        kind,
        required,
      ]),
    ).toEqual([['percent', OpFieldKind.Number, true]])
    expect(missingSharpOptions('scale', {})).toEqual(['percent'])
    expect(missingSharpOptions('opacity', {})).toEqual(['percent'])
  })

  it('check the range, in words', () => {
    expect(
      Object.keys(sharpOptionProblems('scale', { percent: 5000 })),
    ).toEqual(['percent'])
    expect(
      Object.keys(sharpOptionProblems('opacity', { percent: 500 })),
    ).toEqual(['percent'])
    expect(sharpOptionProblems('scale', { percent: 50 })).toEqual({})
    expect(sharpOptionProblems('opacity', { percent: 0 })).toEqual({})
  })
})
