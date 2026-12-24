// @vitest-environment node
import { describe, expect, it } from 'vitest'

import { CliUsageError } from '../cli.ts'
import {
  lutEditCommand,
  lutRedoCommand,
  lutStepAddCommand,
  lutStepDisableCommand,
  lutStepEnableCommand,
  lutStepGroupCommand,
  lutStepMoveCommand,
  lutStepRemoveCommand,
  lutStepRenameCommand,
  lutStepResetCommand,
  lutStepSetCommand,
  lutStepUngroupCommand,
  lutUndoCommand,
} from './lut-recipe.ts'

function options(parsed: { kind: string; options?: unknown }): unknown {
  if (parsed.kind !== 'run') throw new Error('Expected a command to run.')
  return parsed.options
}

describe('the recipe commands of a LUT', () => {
  it.each([lutEditCommand, lutUndoCommand, lutRedoCommand])(
    '$name takes a LUT and nothing else',
    (command) => {
      expect(options(command.parse(['look']))).toMatchObject({ lutId: 'look' })
      expect(() => command.parse([])).toThrow()
      expect(() => command.parse(['look', 'more'])).toThrow(CliUsageError)
    },
  )

  it('adds a colour step or a LUT, in a group if asked', () => {
    expect(
      options(
        lutStepAddCommand.parse([
          'look',
          '--op',
          'modulate',
          '--options',
          '{"saturation":0.5}',
          '--index',
          '1',
          '--into',
          'group',
        ]),
      ),
    ).toMatchObject({
      lutId: 'look',
      op: 'modulate',
      options: { saturation: 0.5 },
      index: 1,
      into: 'group',
    })
    expect(
      options(
        lutStepAddCommand.parse([
          'look',
          '--lut',
          'b',
          '--lut-input',
          'linear',
        ]),
      ),
    ).toMatchObject({ lut: 'b', lutInput: 'linear' })
  })

  it('has no flags for what a LUT cannot hold', () => {
    for (const flag of ['--mask', '--source', '--fill']) {
      expect(() => lutStepAddCommand.parse(['look', flag, '{}'])).toThrow()
    }
  })

  it('names the step the other commands change', () => {
    for (const command of [
      lutStepSetCommand,
      lutStepResetCommand,
      lutStepRemoveCommand,
      lutStepEnableCommand,
      lutStepDisableCommand,
      lutStepRenameCommand,
    ]) {
      expect(options(command.parse(['look', 'step']))).toMatchObject({
        lutId: 'look',
        stepId: 'step',
      })
      expect(() => command.parse(['look'])).toThrow()
    }
    expect(
      options(lutStepMoveCommand.parse(['look', 'step', '2'])),
    ).toMatchObject({ to: 2 })
    expect(options(lutStepUngroupCommand.parse(['look', 'g']))).toMatchObject({
      groupId: 'g',
    })
    expect(
      options(lutStepGroupCommand.parse(['look', 'a,b', '--name', 'Warm'])),
    ).toMatchObject({ stepIds: 'a,b', name: 'Warm' })
  })
})
