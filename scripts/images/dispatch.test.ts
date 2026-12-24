// @vitest-environment node
import { describe, expect, it } from 'vitest'

import { CliUsageError } from './cli.ts'
import { COMMANDS } from './commands/index.ts'
import { dispatch, mainUsage } from './dispatch.ts'

function commandNamed(name: string): (typeof COMMANDS)[number] {
  const command = COMMANDS.find((candidate) => candidate.name === name)
  if (!command) throw new Error(`No command named ${name}`)
  return command
}

describe('dispatch', () => {
  it.each([[[]], [['--help']], [['-h']]])(
    'shows the overall help for %j',
    (argv) => {
      expect(dispatch(COMMANDS, argv)).toEqual({
        kind: 'help',
        json: false,
        progress: false,
      })
    },
  )

  it('selects the command and passes the remaining arguments to it', () => {
    expect(
      dispatch(COMMANDS, ['upscale', 'in', 'out', '--scale', '2']),
    ).toEqual({
      kind: 'run',
      command: commandNamed('upscale'),
      argv: ['in', 'out', '--scale', '2'],
      json: false,
      progress: false,
    })
  })

  it('takes --progress from anywhere and removes it', () => {
    expect(
      dispatch(COMMANDS, ['upscale', '--progress', '--job', '{}']),
    ).toMatchObject({
      kind: 'run',
      argv: ['--job', '{}'],
      progress: true,
    })
  })

  it('leaves --help after a command to that command', () => {
    expect(dispatch(COMMANDS, ['sharp', '--help'])).toMatchObject({
      kind: 'run',
      argv: ['--help'],
    })
  })

  it('rejects an unknown command and shows the overall help', () => {
    const run = (): unknown => dispatch(COMMANDS, ['build', 'in', 'out'])

    expect(run).toThrow(CliUsageError)
    expect(run).toThrow('Unknown command "build"')
    try {
      run()
    } catch (error) {
      expect(error).toHaveProperty('usage', mainUsage(COMMANDS))
    }
  })
})

describe('mainUsage', () => {
  it('lists every command with its summary', () => {
    const usage = mainUsage(COMMANDS)
    for (const command of COMMANDS) {
      expect(usage).toContain(command.name)
      expect(usage).toContain(command.summary)
    }
  })
})

describe('COMMANDS', () => {
  it('offers every command', () => {
    const names: string[] = []
    for (const command of COMMANDS) names.push(command.name)
    expect(names).toEqual([
      'sharp',
      'info',
      'upscale',
      'models',
      'credits',
      'formats',
      'schema',
      'user list',
      'user show',
      'api-key create',
      'api-key list',
      'api-key cancel',
      'webhook create',
      'webhook list',
      'webhook remove',
      'webhook turn-on',
      'webhook test',
      'webhook deliveries',
      'activity list',
      'agent list',
      'agent approve',
      'agent remove',
      'api document',
      'keys list',
      'keys set',
      'keys unset',
      'keys reset',
      'keys export',
      'keys import',
      'source add',
      'source list',
      'source show',
      'source search',
      'source similar',
      'source caption',
      'source text',
      'source text-script',
      'source usage',
      'source delete',
      'lut import',
      'lut list',
      'lut categories',
      'lut usage',
      'lut delete',
      'lut export',
      'lut edit',
      'lut undo',
      'lut redo',
      'lut step add',
      'lut step set',
      'lut step reset',
      'lut step remove',
      'lut step move',
      'lut step enable',
      'lut step disable',
      'lut step group',
      'lut step rename',
      'lut step ungroup',
      'document create',
      'document create-each',
      'document list',
      'document show',
      'document rename',
      'document move',
      'document delete',
      'document export',
      'document preview',
      'document import',
      'document undo',
      'document redo',
      'document canvas',
      'document step add',
      'document step remove',
      'document step move',
      'document step set',
      'document step reset',
      'document step convert',
      'document step enable',
      'document step disable',
      'document step group',
      'document step rename',
      'document step ungroup',
      'document step run',
      'document step paint',
      'document step paint-mask',
      'document step mask-colour-range',
      'document step remove-background',
      'document step depth-map',
      'document step sky-selection',
      'document step person-selection',
      'document step face-selection',
      'document step click-select',
      'document step remove-object',
      'document step portrait-focus add',
      'document step portrait-focus set',
      'document step portrait-focus depth',
      'document step clear-painting',
      'document select',
      'document step coordinates',
      'document sample',
      'ai tools',
      'ai catalogue',
      'export',
      'export formats',
      'workflow create',
      'workflow show',
      'workflow list',
      'workflow update',
      'workflow add-sources',
      'workflow rename',
      'workflow undo',
      'workflow redo',
      'workflow delete',
      'workflow run',
      'workflow preview',
      'workflow results',
      'workflow runs',
      'workflow cancel',
      'workflow run delete',
      'workflow run show',
      'result list',
      'result show',
      'result delete',
      'result save',
      'result clear-unused',
      'job list',
      'job show',
      'job cancel',
      'worker',
    ])
  })

  it.each(COMMANDS.map((command) => [command.name, command] as const))(
    '%s documents itself under pnpm images',
    (name, command) => {
      expect(command.usage).toMatch(new RegExp(`^Usage: pnpm images ${name}`))
    },
  )
})
