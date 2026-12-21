// @vitest-environment node
import { describe, expect, it } from 'vitest'

import { modelManifest } from '../../src/lib/images/upscale-models.ts'
import {
  EXCLUDED_MODELS,
  MissingModelLicenceError,
  licenceFor,
} from './model-licences.ts'

describe('licenceFor', () => {
  it('gives the catalogue the licence recorded for each model', () => {
    for (const model of modelManifest().models) {
      expect(licenceFor(model.name)).toEqual(model.licence)
    }
  })

  it('refuses a model whose licence has not been checked', () => {
    expect(() => licenceFor('new-upstream-model')).toThrow(
      MissingModelLicenceError,
    )
  })

  it('never pins an excluded model', () => {
    for (const model of modelManifest().models) {
      expect(EXCLUDED_MODELS.has(model.name)).toBe(false)
    }
  })
})
