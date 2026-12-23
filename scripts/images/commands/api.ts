import { z } from 'zod'

import type { ApiDocument } from '../../../src/features/api-docs/api-document-contract.ts'
import { parseWithSchema } from '../../../src/lib/images/validation.ts'
import { ApiDocumentService } from '../../../src/server/services/api-document-service.ts'
import { PROGRAM, defineCommand, parseCliArgs } from '../cli.ts'
import type { ArgsOptions, ParsedCommand } from '../cli.ts'

const USAGE = `Usage: ${PROGRAM} api document

Prints the website's API as an OpenAPI document in JSON: every endpoint, what it
takes and all it can answer. Its info.description is a guide in Markdown to
signing in, paging, trying again and handling each error. The website has the
same at /developers.

Options:
  -h, --help           Show this help`

const ARGS = {
  allowPositionals: false,
  strict: true,
  options: { help: { type: 'boolean', short: 'h' } },
} as const satisfies ArgsOptions

const apiDocumentOptionsSchema = z.strictObject({})
type ApiDocumentOptions = z.output<typeof apiDocumentOptionsSchema>

function parse(argv: readonly string[]): ParsedCommand<ApiDocumentOptions> {
  const { values } = parseCliArgs(ARGS, argv, USAGE)
  if (values.help) return { kind: 'help' }
  return { kind: 'run', options: parseWithSchema(apiDocumentOptionsSchema, {}) }
}

/** Loaded only for this command, since it needs the whole API. */
async function describeApi(): Promise<ApiDocument> {
  const { describeOwnApi } = await import(
    '../../../src/server/api/own-api-document.ts'
  )
  return describeOwnApi()
}

export const apiDocumentCommand = defineCommand({
  name: 'api document',
  summary: 'Print the description of the API, for apps and scripts',
  usage: USAGE,
  schema: apiDocumentOptionsSchema,
  parse,
  run: () => new ApiDocumentService(describeApi).document(),
  format: (document) => JSON.stringify(document, null, 2),
})
