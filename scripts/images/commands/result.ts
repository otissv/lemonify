import { z } from 'zod'

import { ResultKind } from '../../../src/server/dao/result-dao.ts'
import { RESULT_SORTS } from '../../../src/features/results/result-requests.ts'
import { toResultView } from '../../../src/server/services/result-service.ts'
import { defineAppCommand } from '../app-command.ts'
import { saveResult } from '../save-result.ts'
import {
  PAGE_FLAGS,
  PAGE_SHAPE,
  PAGE_SYNOPSIS,
  pageHelp,
} from './list-flags.ts'

const id = z.string().min(1)

const text = z.string().optional()

export const resultListCommand = defineAppCommand({
  name: 'result list',
  summary: 'List your results, a page at a time',
  synopsis: `[--document <id>] [--run <id>] [--kind <kind>] ${PAGE_SYNOPSIS}`,
  help: `Lists a page of the images that cost work or that you asked for: AI step
results, exports and workflow run images. Newest first. Prints next and
previous, the cursors of the pages beside it, or null at an end of the list,
and how much space all your results take of what you may use.

Options:
  --document <id>      Only this document's results
  --run <id>           Only this workflow run's results
  --kind <kind>        ${Object.values(ResultKind).join(', ')}
${pageHelp(`${RESULT_SORTS.join(' (the default) or ')}, by when they were made`)}`,
  shape: {
    document: text,
    run: text,
    kind: text,
    ...PAGE_SHAPE,
  },
  flags: {
    document: { type: 'string' },
    run: { type: 'string' },
    kind: { type: 'string' },
    ...PAGE_FLAGS,
  },
  async run({ app, actor, options }) {
    const { document, run, ...page } = options
    const { items, next, previous } = await app.results.list(actor, {
      ...page,
      documentId: document,
      runId: run,
    })
    return {
      results: items,
      next,
      previous,
      usage: await app.results.usage(actor),
    }
  },
})

export const resultShowCommand = defineAppCommand({
  name: 'result show',
  summary: 'Print one result',
  synopsis: '<id>',
  help: 'Prints one result: its kind, file name, size and what made it.',
  shape: { id },
  positionals: ['id'],
  async run({ app, actor, options }) {
    return { result: toResultView(await app.results.get(actor, options.id)) }
  },
})

export const resultDeleteCommand = defineAppCommand({
  name: 'result delete',
  summary: 'Delete a result',
  synopsis: '<id>',
  help: 'Deletes a result. An AI step result that is deleted runs again when it is next needed.',
  shape: { id },
  positionals: ['id'],
  async run({ app, actor, options }) {
    await app.results.delete(actor, options.id)
    return { deleted: options.id }
  },
})

export const resultSaveCommand = defineAppCommand({
  name: 'result save',
  summary: 'Write a result to disk',
  synopsis: '<id> --out <path>',
  help: `Writes a result's image to --out: a file path, or a folder to use the
result's own file name.

Options:
  --out <path>         Where to write the image (required)`,
  shape: { id, out: z.string().min(1) },
  positionals: ['id'],
  flags: { out: { type: 'string' } },
  async run({ app, actor, options }) {
    const saved = await saveResult(app, actor, options.id, options.out)
    return { id: options.id, ...saved }
  },
})

export const resultClearUnusedCommand = defineAppCommand({
  name: 'result clear-unused',
  summary: "Delete a document's AI results its pipeline no longer uses",
  synopsis: '<documentId>',
  help: `Deletes the AI step results the document's current pipeline does not use.
Exports are kept. An undo that brings a step back runs that step again.`,
  shape: { documentId: id },
  positionals: ['documentId'],
  async run({ app, actor, options }) {
    return app.renders.clearUnusedResults(actor, options.documentId)
  },
})
