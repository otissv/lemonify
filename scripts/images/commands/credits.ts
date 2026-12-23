import { z } from 'zod'

import type { CreditedModel } from '../../../src/lib/images/credited-model.ts'
import { CreditService } from '../../../src/server/services/credit-service.ts'
import { PROGRAM, defineCommand, parseCliArgs } from '../cli.ts'
import type { ArgsOptions, ParsedCommand } from '../cli.ts'

const NAME_COLUMN = 36
const DESCRIPTION_COLUMN = 40
const AUTHOR_COLUMN = 24

const USAGE = `Usage: ${PROGRAM} credits

Lists the standard LUTs and the models whose licence requires credit
(CC BY 4.0), each with its authors, the licence and where it is published, as
Help > Credits does on the website. Models under other licences need no
credit and are not listed.

Options:
  -h, --help           Show this help`

const ARGS = {
  allowPositionals: false,
  strict: true,
  options: { help: { type: 'boolean', short: 'h' } },
} as const satisfies ArgsOptions

const creditsOptionsSchema = z.strictObject({})
type CreditsOptions = z.output<typeof creditsOptionsSchema>

function parse(argv: readonly string[]): ParsedCommand<CreditsOptions> {
  const { values } = parseCliArgs(ARGS, argv, USAGE)
  if (values.help) return { kind: 'help' }
  return { kind: 'run', options: {} }
}

async function run(_options: CreditsOptions): Promise<CreditedModel[]> {
  return new CreditService().list()
}

function format(credits: CreditedModel[]): string {
  const lines: string[] = []
  for (const model of credits) {
    lines.push(
      `${model.name.padEnd(NAME_COLUMN)}${model.description.padEnd(DESCRIPTION_COLUMN)}${model.author.padEnd(AUTHOR_COLUMN)}${model.licence}`,
      `  ${model.source}`,
      `  ${model.licenceUrl}`,
    )
    if (model.changes !== undefined) lines.push(`  Changed: ${model.changes}`)
  }
  return lines.join('\n')
}

export const creditsCommand = defineCommand({
  name: 'credits',
  summary: 'List the LUTs and models whose licence requires credit',
  usage: USAGE,
  schema: creditsOptionsSchema,
  parse,
  run,
  format,
})
