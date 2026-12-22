// @vitest-environment node
import { readFileSync, readdirSync } from 'node:fs'
import path from 'node:path'

import { expect, it } from 'vitest'

import { pinnedFileSchema } from '../models/pinned.ts'
import { everyOnnxModel } from './every-model.ts'

const CATALOGUE = /-models\.json$/

function pinnedAddresses(value: unknown): string[] {
  if (typeof value !== 'object' || value === null) return []
  const file = pinnedFileSchema.safeParse(value)
  if (file.success) return [file.data.url]
  return Object.values(value).flatMap(pinnedAddresses)
}

it('lists every file pinned in every catalogue', () => {
  const pinned = new Set<string>()
  for (const name of readdirSync(import.meta.dirname)) {
    if (!CATALOGUE.test(name)) continue
    const text = readFileSync(path.join(import.meta.dirname, name), 'utf8')
    for (const url of pinnedAddresses(JSON.parse(text))) pinned.add(url)
  }
  const listed = new Set<string>()
  for (const { files } of everyOnnxModel())
    for (const { url } of files) listed.add(url)
  expect(pinned.size).toBeGreaterThan(0)
  expect([...listed].sort()).toEqual([...pinned].sort())
})
