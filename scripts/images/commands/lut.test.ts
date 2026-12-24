// @vitest-environment node
import { describe, expect, it } from 'vitest'

import { createLutStep } from '../../../src/features/luts/lut-step.ts'
import {
  documentStepAddCommand,
  documentStepSetCommand,
  lutChange,
} from './document-step.ts'
import {
  lutCategoriesCommand,
  lutDeleteCommand,
  lutExportCommand,
  lutImportCommand,
  lutListCommand,
  lutUsageCommand,
} from './lut.ts'
import { CliUsageError } from '../cli.ts'

function options(parsed: { kind: string; options?: unknown }): unknown {
  if (parsed.kind !== 'run') throw new Error('Expected a command to run.')
  return parsed.options
}

describe('lut commands (LUT decisions 2 to 7)', () => {
  it('takes a file to import, and ids to delete or look up', () => {
    expect(options(lutImportCommand.parse(['warm.cube']))).toMatchObject({
      path: 'warm.cube',
    })
    expect(options(lutDeleteCommand.parse(['a', 'b']))).toMatchObject({
      ids: ['a', 'b'],
    })
    expect(options(lutUsageCommand.parse(['a']))).toMatchObject({ id: 'a' })
  })

  it('lists your own LUTs, or the standard ones, by category if asked', () => {
    expect(options(lutListCommand.parse([]))).toMatchObject({
      standard: false,
    })
    expect(options(lutListCommand.parse(['--standard']))).toMatchObject({
      standard: true,
    })
    expect(
      options(lutListCommand.parse(['--category', 'film-simulation'])),
    ).toMatchObject({ category: 'film-simulation' })
    expect(
      options(lutListCommand.parse(['--subcategory', 'warm'])),
    ).toMatchObject({ subcategory: 'warm' })
    expect(() => lutListCommand.parse(['--category', ''])).toThrow()
    expect(lutCategoriesCommand.parse([])).toMatchObject({ kind: 'run' })
  })

  it('exports a document’s colour steps, 33 points and cube unless told otherwise', () => {
    expect(
      options(lutExportCommand.parse(['doc', '--out', 'look.cube'])),
    ).toMatchObject({
      documentId: 'doc',
      out: 'look.cube',
      grid: 33,
      format: 'cube',
    })
    expect(
      options(
        lutExportCommand.parse([
          'doc',
          '--out',
          '.',
          '--grid',
          '65',
          '--format',
          'hald',
        ]),
      ),
    ).toMatchObject({ grid: 65, format: 'hald' })
  })

  it('refuses a grid it does not offer, and an export with nowhere to write', () => {
    expect(() =>
      lutExportCommand.parse(['doc', '--out', 'x', '--grid', '20']),
    ).toThrow()
    expect(() => lutExportCommand.parse(['doc'])).toThrow()
    expect(() => lutImportCommand.parse(['a', 'b'])).toThrow(CliUsageError)
  })

  it('adds and sets a LUT step', () => {
    expect(
      options(
        documentStepAddCommand.parse([
          'doc',
          '--lut',
          'grade',
          '--lut-input',
          'linear',
        ]),
      ),
    ).toMatchObject({ lut: 'grade', lutInput: 'linear' })
    expect(
      options(documentStepSetCommand.parse(['doc', 'step', '--no-lut'])),
    ).toMatchObject({ noLut: true })
  })

  it('sets a LUT for the user named with --user, and refuses other settings beside it', () => {
    const step = createLutStep('grade')
    const given = { user: 'Ann', lut: 'warm', noLut: false }

    expect(lutChange(step, given)).toEqual({
      type: 'set-lut',
      stepId: step.id,
      lutId: 'warm',
      input: step.input,
    })
    expect(() => lutChange(step, { ...given, clipped: 'on' })).toThrow(
      'without the other settings',
    )
  })
})
