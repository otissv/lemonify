// @vitest-environment node
import { readFile } from 'node:fs/promises'
import { describe, expect, it } from 'vitest'

import { modelCreditsMarkdown } from '../../src/lib/images/model-credit.ts'
import { MODEL_CREDITS_DOC } from './model-licences.ts'

describe('doc/model-credits.md', () => {
  it('is up to date with the catalogues', async () => {
    expect(await readFile(MODEL_CREDITS_DOC, 'utf8')).toBe(
      modelCreditsMarkdown(),
    )
  })
})
