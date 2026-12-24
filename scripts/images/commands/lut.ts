import { createReadStream } from 'node:fs'
import { stat } from 'node:fs/promises'
import path from 'node:path'

import { z } from 'zod'

import {
  DEFAULT_LUT_GRID,
  LUT_GRIDS,
  LutFormat,
  LutFormatSchema,
} from '../../../src/features/luts/lut-export.ts'
import { LutRefusedBecause } from '../../../src/features/luts/deleted-luts.ts'
import { ErrorKind, ValidationError } from '../../../src/server/errors.ts'
import { toLutSummary } from '../../../src/server/services/lut-service.ts'
import { defineAppCommand } from '../app-command.ts'
import { writeAtomically } from '../save-result.ts'
import {
  CHOSEN_FLAGS,
  CHOSEN_LIMIT,
  CHOSEN_SHAPE,
  chosenHelp,
  chosenSynopsis,
  selectionOf,
} from './chosen-items.ts'
import {
  LIST_FLAGS,
  LIST_SHAPE,
  LIST_SYNOPSIS,
  listHelp,
  listQuery,
} from './list-flags.ts'

const id = z.string().min(1)

export const lutImportCommand = defineAppCommand({
  name: 'lut import',
  summary: 'Add a LUT file to your library',
  synopsis: '<path>',
  help: `Adds the LUT at <path>, a .cube file (1D or 3D) or a Hald PNG, to your
library and prints it. LUT steps pick their LUT from the library by id.
The LUT goes by the name of its file, also when its colours are those of a
standard LUT or of another of yours. A LUT of yours with the same name and the
same colours is not added again: "added" is then false, and the LUT printed is
the one already in your library.`,
  shape: { path: z.string().min(1) },
  positionals: ['path'],
  async run({ app, actor, options }) {
    const file = path.resolve(options.path)
    const info = await stat(file).catch(() => undefined)
    if (info === undefined || !info.isFile()) {
      throw new ValidationError('That file does not exist.')
    }
    const { lut, created } = await app.luts.import(
      actor,
      createReadStream(file),
      path.basename(file),
    )
    return {
      lut: toLutSummary(lut),
      added: created,
      ...(created ? {} : { message: 'Already in your library.' }),
    }
  },
})

export const lutListCommand = defineAppCommand({
  name: 'lut list',
  summary: 'List your LUTs, or the standard ones, a page at a time',
  synopsis: `[--standard] [--category <id>] [--subcategory <id>] ${LIST_SYNOPSIS}`,
  help: `Lists a page of the LUTs in your library. With --standard, lists instead the
standard LUTs that ship with Lemonify, which every User can use in a LUT step
and nobody can delete, each with its name, category, subcategory and
description. \`lut categories\` lists the categories and subcategories, and
\`credits\` says who made the LUTs. Prints total, how many there are in all, and
next and previous, the cursors of the pages beside it, or null at an end of the
list.

Options:
  --standard           List the standard LUTs
  --category <id>      List one category of standard LUTs
  --subcategory <id>   List one subcategory, of that category or of all
${listHelp({
  search: 'List those whose name holds every word of <text>',
  sort: 'newest (the default), oldest or name; for the standard LUTs, name (the default) or name_descending',
})}`,
  shape: {
    standard: z.boolean().default(false),
    category: id.optional(),
    subcategory: id.optional(),
    ...LIST_SHAPE,
  },
  flags: {
    standard: { type: 'boolean' },
    category: { type: 'string' },
    subcategory: { type: 'string' },
    ...LIST_FLAGS,
  },
  async run({ app, actor, options }) {
    const { standard, category, subcategory } = options
    const isStandard =
      standard || category !== undefined || subcategory !== undefined
    const query = listQuery(options)
    const { items, ...page } = isStandard
      ? await app.luts.standard({ ...query, category, subcategory })
      : await app.luts.list(actor, query)
    return { luts: items, ...page }
  },
})

export const lutCategoriesCommand = defineAppCommand({
  name: 'lut categories',
  summary: 'List the categories of the standard LUTs',
  synopsis: '',
  help: `Lists the categories the standard LUTs are filed under, and the
subcategories of each, with the ids \`lut list\` takes.`,
  shape: {},
  async run({ app }) {
    return { categories: app.luts.categories() }
  },
})

export const lutUsageCommand = defineAppCommand({
  name: 'lut usage',
  summary: 'List the documents, workflows and LUT recipes that use a LUT',
  synopsis: '<id>',
  help: `Lists your documents and workflows with a step that uses the LUT now, and your
other LUTs whose recipe uses it, as kind "lut".
A LUT is deleted only when this list is empty.`,
  shape: { id },
  positionals: ['id'],
  async run({ app, actor, options }) {
    return { users: await app.luts.usage(actor, options.id) }
  },
})

export const lutDeleteCommand = defineAppCommand({
  name: 'lut delete',
  summary: 'Delete LUTs nothing uses',
  synopsis: chosenSynopsis('lutId'),
  help: `Deletes each LUT named, ${CHOSEN_LIMIT}, or with --all every one of yours.
A LUT that a document, a workflow or another LUT's recipe uses (see
\`lut usage\`), that ships with Lemonify, or that is not yours, is refused; the
others are still deleted. A LUT's own recipe is deleted with it. Prints how many were deleted and refused, and the first refusals with their reasons,
and exits with the code of the first (3 not found, 4 in use or a standard LUT),
or 0 when every LUT was deleted.

Options:
${chosenHelp({ id: 'lutId', one: 'LUT', command: 'lut list --search' })}`,
  shape: CHOSEN_SHAPE,
  variadic: 'ids',
  flags: CHOSEN_FLAGS,
  async run({ app, actor, options }) {
    return app.luts.delete(actor, selectionOf(options, 'LUTs'))
  },
  failure: ({ refusals: [first] }) => {
    if (first === undefined) return undefined
    return first.because === LutRefusedBecause.Missing
      ? ErrorKind.NotFound
      : ErrorKind.Conflict
  },
})

export const lutExportCommand = defineAppCommand({
  name: 'lut export',
  summary: "Export a document's colour steps as a LUT",
  synopsis:
    '<documentId> --out <path> [--grid <17|33|65>] [--format <cube|hald>]',
  help: `Works out the LUT of the document's colour steps without a mask, in pipeline
order, writes it to --out and keeps it in your library under the document's
name. Steps a LUT cannot hold (blur, masked steps, layers, AI steps and so
on) are left out and listed in "leftOut" with the reason.

Options:
  --out <path>         Where to write the file (required); a folder uses the
                       document's name
  --grid <n>           Points a side: ${LUT_GRIDS.join(', ')} (default ${DEFAULT_LUT_GRID})
  --format <name>      cube (default) or hald, a 16-bit PNG. A Hald image holds
                       only square grids, so the nearest is used: 16, 36 or 64`,
  shape: {
    documentId: id,
    out: z.string().min(1),
    grid: z.coerce
      .number()
      .pipe(z.literal([...LUT_GRIDS]))
      .default(DEFAULT_LUT_GRID),
    format: LutFormatSchema.default(LutFormat.Cube),
  },
  positionals: ['documentId'],
  flags: {
    out: { type: 'string' },
    grid: { type: 'string' },
    format: { type: 'string' },
  },
  async run({ app, actor, options }) {
    const { documentId, grid, format, out } = options
    const exported = await app.lutExports.export(actor, documentId, {
      grid,
      format,
    })
    const file = await app.luts.file(actor, exported.lut.id, { format })
    const written = await writeAtomically(out, file.fileName, file.stream)
    return { path: written, bytes: file.bytes, ...exported }
  },
})
