/**
 * Builds the shipped standard LUTs from the Q-DDL packs as downloaded:
 * one packed file a LUT in `standard-luts/` and their catalogue in
 * `migrations/standard-luts.json`.
 *
 *   node --experimental-transform-types --import ./scripts/images/register-alias.ts scripts/luts/build-standard-luts.ts <folder of packs>
 */
import { createHash } from 'node:crypto'
import { mkdirSync, readFileSync, readdirSync, writeFileSync } from 'node:fs'
import path from 'node:path'
import { gzipSync } from 'node:zlib'

import { parseCube } from '../../src/features/luts/cube-file.ts'
import { encodeLut } from '../../src/features/luts/lut.ts'
import {
  LutCategory,
  packStandardLut,
  unpackStandardLut,
} from '../../src/features/luts/standard-lut.ts'
import { STANDARD_LUTS_ROOT } from '../../src/server/tools/standard-lut-store.ts'

const CATALOGUE = 'migrations/standard-luts.json'
const PACK_FOLDER = /^Q-DDL_Pack_(\d+)$/
const PACKS_PER_CATEGORY = 5
/** The categories in pack order: packs 1 to 5 are the first, and so on. */
const CATEGORY_ORDER = [
  LutCategory.Cinematic,
  LutCategory.ColorGrading,
  LutCategory.FilmSimulation,
  LutCategory.ColorMoods,
]

type Cube = { file: string; pack: number }

function cubesUnder(root: string): Cube[] {
  const cubes: Cube[] = []
  for (const entry of readdirSync(root, {
    recursive: true,
    encoding: 'utf8',
  })) {
    if (!entry.endsWith('.cube')) continue
    const pack = PACK_FOLDER.exec(path.basename(path.dirname(entry)))?.[1]
    if (pack === undefined) throw new Error(`${entry} is not in a pack folder.`)
    cubes.push({ file: path.join(root, entry), pack: Number(pack) })
  }
  return cubes.sort((a, b) => a.pack - b.pack || a.file.localeCompare(b.file))
}

function categoryOf(pack: number): LutCategory {
  const category = CATEGORY_ORDER[Math.ceil(pack / PACKS_PER_CATEGORY) - 1]
  if (category === undefined) throw new Error(`Pack ${pack} has no category.`)
  return category
}

function build(source: string): number {
  mkdirSync(STANDARD_LUTS_ROOT, { recursive: true })
  const catalogue = []
  const seen = new Set<string>()
  for (const { file, pack } of cubesUnder(source)) {
    const packed = packStandardLut(parseCube(readFileSync(file, 'utf8')))
    const encoded = encodeLut(unpackStandardLut(packed))
    const contentHash = createHash('sha256').update(encoded).digest('hex')
    if (seen.has(contentHash)) continue
    seen.add(contentHash)
    const name = path.basename(file, '.cube')
    const id = `standard-${name.toLowerCase()}`
    writeFileSync(
      path.join(STANDARD_LUTS_ROOT, `${contentHash}.gz`),
      gzipSync(packed, { level: 9 }),
    )
    const bytes = encoded.byteLength
    catalogue.push({ id, name, category: categoryOf(pack), contentHash, bytes })
  }
  if (new Set(catalogue.map(({ id }) => id)).size !== catalogue.length) {
    throw new Error('Two LUTs share a name.')
  }
  writeFileSync(CATALOGUE, `${JSON.stringify(catalogue, null, 2)}\n`)
  return catalogue.length
}

const [source] = process.argv.slice(2)
if (source === undefined) throw new Error('Name the folder of packs.')
console.log(`${build(source)} standard LUTs`)
