import { createReadStream } from 'node:fs'
import { stat } from 'node:fs/promises'
import path from 'node:path'
import { Readable } from 'node:stream'

import { z } from 'zod'

import {
  DEFAULT_LUT_GRID,
  LUT_GRIDS,
  LutFormat,
  LutFormatSchema,
} from '../../../src/features/luts/lut-export.ts'
import { ValidationError } from '../../../src/server/errors.ts'
import {
  MAX_LUTS_PER_DELETE,
  toLutSummary,
} from '../../../src/server/services/lut-service.ts'
import { defineAppCommand } from '../app-command.ts'
import { writeAtomically } from '../save-result.ts'

const id = z.string().min(1)

export const lutImportCommand = defineAppCommand({
  name: 'lut import',
  summary: 'Add a LUT file to your library',
  synopsis: '<path>',
  help: `Adds the LUT at <path>, a .cube file (1D or 3D) or a Hald PNG, to your
library and prints it. LUT steps pick their LUT from the library by id.
Importing the same LUT again returns the same one.`,
  shape: { path: z.string().min(1) },
  positionals: ['path'],
  async run({ app, actor, options }) {
    const file = path.resolve(options.path)
    const info = await stat(file).catch(() => undefined)
    if (info === undefined || !info.isFile()) {
      throw new ValidationError('That file does not exist.')
    }
    const lut = await app.luts.import(
      actor,
      createReadStream(file),
      path.basename(file),
    )
    return { lut: toLutSummary(lut) }
  },
})

export const lutListCommand = defineAppCommand({
  name: 'lut list',
  summary: 'List your LUTs',
  synopsis: '[--standard] [--category <id>] [--subcategory <id>]',
  help: `Lists the LUTs in your library, newest first. With --standard, lists
instead the standard LUTs that ship with Lemonify, which every User can use in
a LUT step and nobody can delete, each with its name, category, subcategory
and description. \`lut categories\` lists the categories and subcategories, and
\`credits\` says who made the LUTs.

Options:
  --standard           List the standard LUTs, by category and name
  --category <id>      List one category of standard LUTs
  --subcategory <id>   List one subcategory, of that category or of all`,
  shape: {
    standard: z.boolean().default(false),
    category: id.optional(),
    subcategory: id.optional(),
  },
  flags: {
    standard: { type: 'boolean' },
    category: { type: 'string' },
    subcategory: { type: 'string' },
  },
  async run({ app, actor, options }) {
    const { standard, category, subcategory } = options
    if (!standard && category === undefined && subcategory === undefined) {
      const own = await app.luts.list(actor)
      return { luts: own.map(toLutSummary) }
    }
    const luts = await app.luts.standard({ category, subcategory })
    return { luts: luts.map(toLutSummary) }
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
  summary: 'List the documents and workflows that use a LUT',
  synopsis: '<id>',
  help: `Lists your documents and workflows with a step that uses the LUT now.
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
  synopsis: '<id> [<id>…]',
  help: `Deletes each LUT, at most ${MAX_LUTS_PER_DELETE} at once. A LUT that a document
or a workflow uses (see \`lut usage\`), or that is not yours, is refused with
the reason; the others are still deleted. Prints the ids deleted and each
refusal, and exits with the code of the first refusal (3 not found, 4 in
use), or 0 when every LUT was deleted.`,
  shape: { ids: z.array(id).min(1).max(MAX_LUTS_PER_DELETE) },
  variadic: 'ids',
  async run({ app, actor, options }) {
    return app.luts.deleteMany(actor, options.ids)
  },
  failure: (result) => result.refused[0]?.kind,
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
    const file = await app.luts.file(actor, exported.lut.id, format)
    const written = await writeAtomically(
      out,
      file.fileName,
      Readable.from([file.bytes]),
    )
    return {
      path: written,
      bytes: file.bytes.byteLength,
      lut: toLutSummary(exported.lut),
      leftOut: exported.leftOut,
    }
  },
})
