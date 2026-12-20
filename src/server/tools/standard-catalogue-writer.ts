import { createHash } from 'node:crypto'
import { mkdirSync, writeFileSync } from 'node:fs'
import path from 'node:path'
import { gzipSync } from 'node:zlib'

import {
  LUT_TRAIT_LABELS,
  describeLut,
} from '../../features/luts/lut-traits.ts'
import type { LutTrait } from '../../features/luts/lut-traits.ts'
import { encodeLut } from '../../features/luts/lut.ts'
import type { Lut } from '../../features/luts/lut.ts'
import { StandardCatalogueSchema } from '../../features/luts/standard-catalogue.ts'
import type {
  LutCategory,
  StandardCatalogue,
} from '../../features/luts/standard-catalogue.ts'
import { ValidationError } from '../errors.ts'

/** The digits a name's number is written with, so names sort in order. */
const NUMBER_DIGITS = 3

export type NewStandardLut = {
  lut: Lut
  /** What the LUT is called where it comes from; its id and file are made from it. */
  title: string
  source: string
  category: string
  /** Needed when the category is new. */
  categoryLabel?: string
  /** Each of these is worked out from the LUT's colours when not given. */
  subcategory?: string
  name?: string
  description?: string
}

function slugOf(title: string): string {
  const slug = title
    .replace(/\.(cube|png)$/i, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
  if (slug === '') throw new ValidationError(`No id can be made of "${title}".`)
  return slug
}

/** "Warm 004": the next number after the names that start the same way. */
function nextName(catalogue: StandardCatalogue, phrase: string): string {
  let last = 0
  for (const { name } of catalogue.luts) {
    if (!name.startsWith(`${phrase} `)) continue
    const number = Number(name.slice(phrase.length + 1))
    if (Number.isInteger(number)) last = Math.max(last, number)
  }
  return `${phrase} ${String(last + 1).padStart(NUMBER_DIGITS, '0')}`
}

/** Every way a worked out name can start: a trait, or two. */
function isPhrase(stem: string): boolean {
  const labels = Object.values(LUT_TRAIT_LABELS)
  return labels.some(
    (first) =>
      stem === first ||
      labels.some((second) => stem === `${first} ${second.toLowerCase()}`),
  )
}

/**
 * Numbers each worked out name in turn through the categories, so no category
 * has a gap and each carries on from the one before. A name that was given by
 * hand is left as it is.
 */
export function renumbered(catalogue: StandardCatalogue): StandardCatalogue {
  const order = catalogue.categories.map(({ id }) => id)
  const numbered = new RegExp(`^(.+) (\\d{${NUMBER_DIGITS}})$`)
  const inOrder = [...catalogue.luts].sort(
    (a, b) =>
      order.indexOf(a.category) - order.indexOf(b.category) ||
      a.name.localeCompare(b.name, 'en'),
  )
  const counts = new Map<string, number>()
  const names = new Map<string, string>()
  for (const { id, name } of inOrder) {
    const stem = numbered.exec(name)?.[1]
    if (stem === undefined || !isPhrase(stem)) continue
    const next = (counts.get(stem) ?? 0) + 1
    counts.set(stem, next)
    names.set(id, `${stem} ${String(next).padStart(NUMBER_DIGITS, '0')}`)
  }
  const luts = catalogue.luts.map((lut) => ({
    ...lut,
    name: names.get(lut.id) ?? lut.name,
  }))
  return { ...catalogue, luts }
}

/** The categories with the subcategory on its shelf, adding either if it is new. */
function shelve(
  categories: ReadonlyArray<LutCategory>,
  { category, categoryLabel }: NewStandardLut,
  subcategory: string,
): LutCategory[] {
  const known = categories.find(({ id }) => id === category)
  if (known === undefined && categoryLabel === undefined) {
    throw new ValidationError(`Give the new category "${category}" a label.`)
  }
  const shelf = known ?? {
    id: category,
    label: categoryLabel ?? category,
    subcategories: [],
  }
  const labels: Partial<Record<string, string>> = LUT_TRAIT_LABELS
  const held = shelf.subcategories.some(({ id }) => id === subcategory)
  const label = labels[subcategory]
  if (!held && label === undefined) {
    throw new ValidationError(
      `"${subcategory}" is not a subcategory: use one of ${Object.keys(labels).join(', ')}.`,
    )
  }
  const filled = held
    ? shelf
    : {
        ...shelf,
        subcategories: [
          ...shelf.subcategories,
          { id: subcategory, label: label ?? subcategory },
        ],
      }
  if (known === undefined) return [...categories, filled]
  return categories.map((each) => (each.id === category ? filled : each))
}

/** Writes the LUT under the standard LUT folder and returns the catalogue that lists it. */
export function addStandardLut(
  catalogue: StandardCatalogue,
  root: string,
  added: NewStandardLut,
): StandardCatalogue {
  const { lut, source } = added
  const described = describeLut(lut)
  const subcategory: LutTrait | string = added.subcategory ?? described.trait
  const stored = encodeLut(lut)
  const slug = slugOf(added.title)
  const file = `${source}/${slug}.lut.gz`
  const next = StandardCatalogueSchema.parse({
    sources: catalogue.sources,
    categories: shelve(catalogue.categories, added, subcategory),
    luts: [
      ...catalogue.luts,
      {
        id: `standard-${slug}`,
        name: added.name ?? nextName(catalogue, described.phrase),
        description: added.description ?? described.description,
        category: added.category,
        subcategory,
        source,
        file,
        contentHash: createHash('sha256').update(stored).digest('hex'),
        dimension: lut.dimension,
        size: lut.size,
        bytes: stored.byteLength,
      },
    ],
  })
  mkdirSync(path.join(root, source), { recursive: true })
  writeFileSync(path.join(root, file), gzipSync(stored, { level: 9 }))
  return renumbered(next)
}
