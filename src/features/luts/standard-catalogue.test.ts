import { describe, expect, it } from 'vitest'

import {
  StandardCatalogueSchema,
  categoriesOf,
} from '@/features/luts/standard-catalogue'
import { catalogueFixture, entryFixture } from '@/test/standard-catalogue'

function parse(change: Parameters<typeof catalogueFixture>[0]) {
  return StandardCatalogueSchema.safeParse(catalogueFixture(change))
}

const SECOND = entryFixture({
  id: 'standard-b',
  name: 'Cool 01',
  subcategory: 'cool',
  file: 'q-ddl/b.lut.gz',
  contentHash: 'b'.repeat(64),
})

describe('the standard LUT catalogue', () => {
  it('accepts LUTs filed under its categories and sources', () => {
    expect(parse({ luts: [entryFixture(), SECOND] }).success).toBe(true)
  })

  it.each(['id', 'name', 'file', 'contentHash'] as const)(
    'refuses two LUTs with the same %s',
    (key) => {
      const twin = { ...SECOND, [key]: entryFixture()[key] }

      expect(parse({ luts: [entryFixture(), twin] }).success).toBe(false)
    },
  )

  it.each([
    ['an unknown category', { category: 'nope' }],
    ['an unknown subcategory', { subcategory: 'nope' }],
    ['an unknown source', { source: 'nope' }],
    ['a file above the folder', { file: '../secret.lut.gz' }],
    ['an absolute file', { file: '/etc/passwd' }],
    ['no description', { description: '' }],
  ])('refuses %s', (_, change) => {
    expect(parse({ luts: [entryFixture(change)] }).success).toBe(false)
  })

  it('refuses a category called as the User’s own LUTs are', () => {
    const categories = [{ id: 'own', label: 'Own', subcategories: [] }]

    expect(parse({ categories, luts: [] }).success).toBe(false)
  })

  it('refuses a subcategory called as the choice of all of them is', () => {
    const subcategories = [{ id: 'all', label: 'All' }]
    const categories = [{ id: 'cinematic', label: 'Cinematic', subcategories }]

    expect(parse({ categories, luts: [] }).success).toBe(false)
  })

  it('lists only the categories and subcategories that hold LUTs', () => {
    const catalogue = StandardCatalogueSchema.parse(catalogueFixture())

    expect(categoriesOf(catalogue)).toEqual([
      {
        id: 'cinematic',
        label: 'Cinematic',
        subcategories: [{ id: 'warm', label: 'Warm' }],
      },
    ])
  })
})
