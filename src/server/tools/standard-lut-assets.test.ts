// @vitest-environment node
import { createHash } from 'node:crypto'
import { readFile, readdir } from 'node:fs/promises'
import path from 'node:path'
import { gunzipSync } from 'node:zlib'
import { describe, expect, it } from 'vitest'

import { decodeLut } from '@/features/luts/lut'

import { STANDARD_CATALOGUE } from './standard-catalogue'
import { STANDARD_LUTS_ROOT } from './standard-lut-store'

const QDDL = 842
const CATEGORIES = [
  'cinematic',
  'color-grading',
  'film-simulation',
  'color-moods',
]

describe('the shipped standard LUTs', () => {
  it('include the 842 of Q-DDL, in their four categories', () => {
    const qddl = STANDARD_CATALOGUE.luts.filter((l) => l.source === 'q-ddl')

    expect(qddl).toHaveLength(QDDL)
    expect(new Set(qddl.map(({ category }) => category))).toEqual(
      new Set(CATEGORIES),
    )
  })

  it('are numbered in turn through the categories, with no gaps', () => {
    const order = STANDARD_CATALOGUE.categories.map(({ id }) => id)
    const inOrder = [...STANDARD_CATALOGUE.luts].sort(
      (a, b) =>
        order.indexOf(a.category) - order.indexOf(b.category) ||
        a.name.localeCompare(b.name, 'en'),
    )
    const counts = new Map<string, number>()
    for (const { name } of inOrder) {
      const stem = name.slice(0, -4)
      const next = (counts.get(stem) ?? 0) + 1
      counts.set(stem, next)
      expect(name).toBe(`${stem} ${String(next).padStart(3, '0')}`)
    }
  })

  it('have one file each, which holds the LUT the catalogue describes', async () => {
    const root = path.resolve(STANDARD_LUTS_ROOT)
    const files: string[] = []
    for (const file of await readdir(root, { recursive: true })) {
      if (file.endsWith('.gz')) files.push(file.split(path.sep).join('/'))
    }
    expect(files.sort()).toEqual(
      STANDARD_CATALOGUE.luts.map(({ file }) => file).sort(),
    )

    for (const lut of STANDARD_CATALOGUE.luts) {
      const stored = gunzipSync(await readFile(path.join(root, lut.file)))
      expect(stored.byteLength).toBe(lut.bytes)
      expect(createHash('sha256').update(stored).digest('hex')).toBe(
        lut.contentHash,
      )
      expect(decodeLut(stored)).toMatchObject({
        dimension: lut.dimension,
        size: lut.size,
      })
    }
  }, 60_000)
})
