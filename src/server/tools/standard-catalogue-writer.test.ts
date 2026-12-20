// @vitest-environment node
import { createHash } from 'node:crypto'
import { mkdtemp, readFile, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { gunzipSync } from 'node:zlib'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'

import { decodeLut, identityLut } from '@/features/luts/lut'
import { StandardCatalogueSchema } from '@/features/luts/standard-catalogue'
import { catalogueFixture } from '@/test/standard-catalogue'

import { addStandardLut } from './standard-catalogue-writer'
import type { NewStandardLut } from './standard-catalogue-writer'

let root: string

beforeEach(async () => {
  root = await mkdtemp(path.join(tmpdir(), 'standard-catalogue-'))
})

afterEach(async () => {
  await rm(root, { recursive: true, force: true })
})

const added = (change: Partial<NewStandardLut> = {}): NewStandardLut => ({
  lut: identityLut(5),
  title: 'My Look.cube',
  source: 'q-ddl',
  category: 'cinematic',
  ...change,
})

const empty = () => catalogueFixture({ luts: [] })

describe('adding a standard LUT to the catalogue', () => {
  it('writes the LUT and files it by what it does to colour', async () => {
    const catalogue = addStandardLut(empty(), root, added())

    const [entry] = catalogue.luts
    expect(entry).toMatchObject({
      id: 'standard-my-look',
      name: 'Natural 001',
      description: 'Colours close to the original.',
      category: 'cinematic',
      subcategory: 'natural',
      file: 'q-ddl/my-look.lut.gz',
      dimension: 3,
      size: 5,
    })
    const stored = gunzipSync(
      await readFile(path.join(root, 'q-ddl/my-look.lut.gz')),
    )
    expect(decodeLut(stored)).toEqual(identityLut(5))
    expect(entry?.bytes).toBe(stored.byteLength)
    expect(entry?.contentHash).toBe(
      createHash('sha256').update(stored).digest('hex'),
    )
    expect(StandardCatalogueSchema.safeParse(catalogue).success).toBe(true)
  })

  it('numbers a name after the last one like it', () => {
    const first = addStandardLut(empty(), root, added())

    const second = addStandardLut(
      first,
      root,
      added({ lut: identityLut(7), title: 'Other' }),
    )

    expect(second.luts.map(({ name }) => name)).toEqual([
      'Natural 001',
      'Natural 002',
    ])
  })

  it('numbers on through the categories, leaving no gap in any', () => {
    const night = { category: 'night', categoryLabel: 'Night' }
    let catalogue = addStandardLut(empty(), root, added())
    catalogue = addStandardLut(
      catalogue,
      root,
      added({ ...night, lut: identityLut(7), title: 'Later' }),
    )

    catalogue = addStandardLut(
      catalogue,
      root,
      added({ lut: identityLut(9), title: 'Earlier' }),
    )

    expect(catalogue.luts.map(({ id, name }) => [id, name])).toEqual([
      ['standard-my-look', 'Natural 001'],
      ['standard-later', 'Natural 003'],
      ['standard-earlier', 'Natural 002'],
    ])
  })

  it('leaves a name it was given as it is, number and all', () => {
    const first = addStandardLut(empty(), root, added({ name: 'Kodak 500' }))

    const { luts } = addStandardLut(
      first,
      root,
      added({ lut: identityLut(7), title: 'Other' }),
    )

    expect(luts.map(({ name }) => name)).toEqual(['Kodak 500', 'Natural 001'])
  })

  it('takes the name, description and subcategory it is given', () => {
    const { luts } = addStandardLut(
      empty(),
      root,
      added({ name: 'Dusk', description: 'Evening.', subcategory: 'cool' }),
    )

    expect(luts[0]).toMatchObject({
      name: 'Dusk',
      description: 'Evening.',
      subcategory: 'cool',
    })
  })

  it('adds a new category under its label', () => {
    const { categories } = addStandardLut(
      empty(),
      root,
      added({ category: 'night', categoryLabel: 'Night' }),
    )

    expect(categories.at(-1)).toEqual({
      id: 'night',
      label: 'Night',
      subcategories: [{ id: 'natural', label: 'Natural' }],
    })
  })

  it.each<[string, Partial<NewStandardLut>]>([
    ['a new category without a label', { category: 'night' }],
    ['an unknown subcategory', { subcategory: 'nope' }],
    ['an unknown source', { source: 'nope' }],
    ['a title with nothing to make an id from', { title: '!!!' }],
  ])('refuses %s', (_, change) => {
    expect(() => addStandardLut(empty(), root, added(change))).toThrow()
  })

  it('refuses a LUT already there', () => {
    const first = addStandardLut(empty(), root, added())

    expect(() => addStandardLut(first, root, added({ title: 'Twin' }))).toThrow(
      'contentHash',
    )
  })
})
