/**
 * Adds LUTs to the ones that ship with Lemonify: a gzipped file each in
 * `standard-luts/<source>/` and their entries in `standard-luts/catalogue.json`.
 * A LUT's subcategory, name and description are worked out from its colours
 * unless given. The source must already be in the catalogue's `sources`.
 *
 *   node --experimental-transform-types --import ./scripts/images/register-alias.ts scripts/luts/add-standard-lut.ts \
 *     --source <id> --category <id> [--category-label <text>] [--subcategory <id>] \
 *     [--name <text>] [--description <text>] <file.cube>…
 */
import { readFileSync, renameSync, writeFileSync } from 'node:fs'
import path from 'node:path'
import { parseArgs } from 'node:util'

import { parseCube } from '../../src/features/luts/cube-file.ts'
import { StandardCatalogueSchema } from '../../src/features/luts/standard-catalogue.ts'
import { addStandardLut } from '../../src/server/tools/standard-catalogue-writer.ts'
import { STANDARD_LUTS_ROOT } from '../../src/server/tools/standard-lut-store.ts'

const CATALOGUE = path.join(STANDARD_LUTS_ROOT, 'catalogue.json')

const { values, positionals } = parseArgs({
  allowPositionals: true,
  strict: true,
  options: {
    source: { type: 'string' },
    category: { type: 'string' },
    'category-label': { type: 'string' },
    subcategory: { type: 'string' },
    name: { type: 'string' },
    description: { type: 'string' },
  },
})
const { source, category, subcategory, name, description } = values
if (source === undefined || category === undefined) {
  throw new Error('Give --source and --category.')
}
if (positionals.length === 0) throw new Error('Name the .cube files to add.')
if (name !== undefined && positionals.length > 1) {
  throw new Error('--name names one LUT: add one file with it.')
}

let catalogue = StandardCatalogueSchema.parse(
  JSON.parse(readFileSync(CATALOGUE, 'utf8')),
)
for (const file of positionals) {
  catalogue = addStandardLut(catalogue, STANDARD_LUTS_ROOT, {
    lut: parseCube(readFileSync(file, 'utf8')),
    title: path.basename(file),
    source,
    category,
    categoryLabel: values['category-label'],
    subcategory,
    name,
    description,
  })
  // Kept after each file, so a refused one loses none before it.
  writeFileSync(`${CATALOGUE}.part`, `${JSON.stringify(catalogue, null, 2)}\n`)
  renameSync(`${CATALOGUE}.part`, CATALOGUE)
  const added = catalogue.luts.at(-1)
  console.log(`${added?.id}: ${added?.name}`)
}
