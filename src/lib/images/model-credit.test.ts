// @vitest-environment node
import { readFile } from 'node:fs/promises'
import { describe, expect, it } from 'vitest'

import {
  LICENCE_DETAILS,
  MODEL_CREDITS_DOC,
  modelCredit,
  modelCreditsMarkdown,
} from './model-credit.ts'
import { MODEL_LICENCES, modelManifest } from './upscale-models.ts'

const SIAX = {
  description: 'NMKD Siax',
  licence: {
    name: 'CC-BY-4.0',
    author: 'Helaman',
    source: 'https://openmodeldb.info/models/4x-Nomos8kSC',
  },
} as const

describe('modelCredit', () => {
  it('names the model, its author, the licence with its link, and the source', () => {
    expect(modelCredit(SIAX)).toEqual({
      text: 'NMKD Siax by Helaman, licensed under CC BY 4.0',
      licence: 'CC BY 4.0',
      licenceUrl: 'https://creativecommons.org/licenses/by/4.0/',
      author: 'Helaman',
      source: 'https://openmodeldb.info/models/4x-Nomos8kSC',
    })
  })

  it('has a label and a link for every licence the catalogue allows', () => {
    for (const licence of MODEL_LICENCES) {
      expect(LICENCE_DETAILS[licence].label).not.toBe('')
      expect(LICENCE_DETAILS[licence].url).toMatch(/^https:\/\//)
    }
  })
})

describe('the model credits page', () => {
  it('credits every model in the catalogue', () => {
    const markdown = modelCreditsMarkdown()
    for (const model of modelManifest().models) {
      expect(markdown).toContain(`| \`${model.name}\` |`)
    }
  })

  it('is up to date with the catalogue', async () => {
    expect(await readFile(MODEL_CREDITS_DOC, 'utf8')).toBe(
      modelCreditsMarkdown(),
    )
  })
})
