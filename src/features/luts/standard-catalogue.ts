import { z } from 'zod'

/** What a collection of the User's own LUTs is called, so no category may be. */
export const OWN_LUTS = 'own'
/** The choice of every subcategory of a category, so no subcategory may be called it. */
export const ALL_SUBCATEGORIES = 'all'

const SlugSchema = z.string().regex(/^[a-z0-9]+(-[a-z0-9]+)*$/)
const TextSchema = z.string().trim().min(1)
/** A file under the standard LUT folder: no part of it can point outside. */
const FileSchema = z
  .string()
  .regex(/^([a-z0-9][a-z0-9_-]*\/)*[a-z0-9][a-z0-9_.-]*\.lut\.gz$/)

export const LutSourceSchema = z.strictObject({
  name: TextSchema,
  description: TextSchema,
  author: TextSchema,
  licence: TextSchema,
  licenceUrl: z.url(),
  source: z.url(),
  /** What was done to the LUTs as published, which a licence may ask to be said. */
  changes: TextSchema.optional(),
})

export const LutSubcategorySchema = z.strictObject({
  id: SlugSchema.refine((id) => id !== ALL_SUBCATEGORIES),
  label: TextSchema,
})

export const LutCategorySchema = z.strictObject({
  id: SlugSchema.refine((id) => id !== OWN_LUTS),
  label: TextSchema,
  subcategories: z.array(LutSubcategorySchema),
})

export const StandardLutEntrySchema = z.strictObject({
  id: SlugSchema,
  name: TextSchema,
  description: TextSchema,
  category: SlugSchema,
  subcategory: SlugSchema,
  source: SlugSchema,
  file: FileSchema,
  contentHash: z.string().regex(/^[0-9a-f]{64}$/),
  dimension: z.union([z.literal(1), z.literal(3)]),
  size: z.number().int().min(2),
  bytes: z.number().int().positive(),
})

const CatalogueShapeSchema = z.strictObject({
  sources: z.record(SlugSchema, LutSourceSchema),
  categories: z.array(LutCategorySchema),
  luts: z.array(StandardLutEntrySchema),
})

export type LutSource = z.infer<typeof LutSourceSchema>
export type LutCategory = z.infer<typeof LutCategorySchema>
export type StandardLutEntry = z.infer<typeof StandardLutEntrySchema>
export type StandardCatalogue = z.infer<typeof CatalogueShapeSchema>

const UNIQUE = ['id', 'name', 'file', 'contentHash'] as const

function repeats(luts: ReadonlyArray<StandardLutEntry>): string[] {
  const problems: string[] = []
  for (const key of UNIQUE) {
    const seen = new Set<string>()
    for (const lut of luts) {
      if (seen.has(lut[key]))
        problems.push(`Two LUTs have the ${key} ${lut[key]}.`)
      seen.add(lut[key])
    }
  }
  return problems
}

function misfiled({ sources, categories, luts }: StandardCatalogue): string[] {
  const shelves = new Set<string>()
  for (const category of categories) {
    for (const { id } of category.subcategories) {
      shelves.add(`${category.id}/${id}`)
    }
  }
  const problems: string[] = []
  for (const { id, category, subcategory, source } of luts) {
    if (!shelves.has(`${category}/${subcategory}`)) {
      problems.push(`${id} is in no known category and subcategory.`)
    }
    if (!Object.hasOwn(sources, source)) {
      problems.push(`${id} has no known source.`)
    }
  }
  return problems
}

/** The standard LUTs as `standard-luts/catalogue.json` lists them. */
export const StandardCatalogueSchema = CatalogueShapeSchema.superRefine(
  (catalogue, context) => {
    for (const message of [
      ...repeats(catalogue.luts),
      ...misfiled(catalogue),
    ]) {
      context.addIssue({ code: 'custom', message })
    }
  },
)

/** The categories and subcategories that hold at least one LUT, in the catalogue's order. */
export function categoriesOf({
  categories,
  luts,
}: StandardCatalogue): LutCategory[] {
  const held = new Set<string>()
  for (const { category, subcategory } of luts) {
    held.add(`${category}/${subcategory}`)
  }
  const found: LutCategory[] = []
  for (const category of categories) {
    const subcategories = category.subcategories.filter(({ id }) =>
      held.has(`${category.id}/${id}`),
    )
    if (subcategories.length > 0) found.push({ ...category, subcategories })
  }
  return found
}
