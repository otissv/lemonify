// @vitest-environment node
import { describe, expect, it } from 'vitest'

import { creditedModels, modelCreditsMarkdown } from './model-credit.ts'
import { modelManifest } from './upscale-models.ts'

describe('creditedModels', () => {
  it('lists only the models whose licence requires credit, CC BY 4.0', () => {
    const credited = creditedModels()
    const ccBy = modelManifest().models.filter(
      (model) => model.licence.name === 'CC-BY-4.0',
    )
    expect(credited.map((model) => model.name)).toEqual(
      ccBy.map((model) => model.name),
    )
  })

  it('names each one, its authors, a link and the licence (decision 8)', () => {
    expect(
      creditedModels().find((model) => model.name === '4xNomos8kSC'),
    ).toEqual({
      name: '4xNomos8kSC',
      description: 'Nomos 8k SC',
      author: 'Helaman',
      licence: 'CC BY 4.0',
      licenceUrl: 'https://creativecommons.org/licenses/by/4.0/',
      source: 'https://openmodeldb.info/models/4x-Nomos8kSC',
    })
  })

  it('leaves out models with licences that need no credit', () => {
    const names = creditedModels().map((model) => model.name)
    expect(names).not.toContain('4x_NMKD-Siax_200k')
    expect(names).not.toContain('realesrgan-x4plus')
  })
})

describe('the credits page in the docs', () => {
  it('lists the credited models and no other', () => {
    const markdown = modelCreditsMarkdown()
    for (const model of creditedModels())
      expect(markdown).toContain(`| \`${model.name}\` |`)
    expect(markdown).not.toContain('4x_NMKD-Siax_200k')
    expect(markdown).not.toContain('BSD')
  })
})
