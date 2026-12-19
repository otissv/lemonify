// @vitest-environment node
import { createHash } from 'node:crypto'
import { readFile, readdir } from 'node:fs/promises'
import path from 'node:path'
import { gunzipSync } from 'node:zlib'
import { describe, expect, it } from 'vitest'

import { encodeLut } from '@/features/luts/lut'
import { LutCategory, unpackStandardLut } from '@/features/luts/standard-lut'

import catalogue from '../../../migrations/standard-luts.json' with {
  type: 'json',
}
import { STANDARD_LUTS_ROOT } from './standard-lut-store'

const TOTAL = 842

describe('the shipped standard LUTs', () => {
  it('are 842, each with its own id, name and content, in the four categories', () => {
    expect(catalogue).toHaveLength(TOTAL)
    for (const key of ['id', 'name', 'contentHash'] as const) {
      expect(new Set(catalogue.map((entry) => entry[key])).size).toBe(TOTAL)
    }
    expect(new Set(catalogue.map((entry) => entry.category))).toEqual(
      new Set(Object.values(LutCategory)),
    )
  })

  it('have one file each, which unpacks to the content the catalogue names', async () => {
    const files = await readdir(path.resolve(STANDARD_LUTS_ROOT))
    expect(files.filter((file) => file.endsWith('.gz'))).toHaveLength(TOTAL)

    for (const { contentHash, bytes } of catalogue) {
      const packed = await readFile(
        path.resolve(STANDARD_LUTS_ROOT, `${contentHash}.gz`),
      )
      const encoded = encodeLut(unpackStandardLut(gunzipSync(packed)))
      expect(encoded.byteLength).toBe(bytes)
      expect(createHash('sha256').update(encoded).digest('hex')).toBe(
        contentHash,
      )
    }
  }, 60_000)
})
