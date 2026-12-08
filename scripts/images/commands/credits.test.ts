// @vitest-environment node
import { describe, expect, it } from 'vitest'

import { creditedModels } from '../../../src/lib/images/model-credit.ts'
import { CliUsageError } from '../cli.ts'
import { creditsCommand } from './credits.ts'

describe('credits', () => {
  it('takes no arguments', () => {
    expect(creditsCommand.parse([])).toEqual({ kind: 'run', options: {} })
    expect(() => creditsCommand.parse(['extra'])).toThrow(CliUsageError)
  })

  it('lists the models that need credit, as the Credits dialog does', async () => {
    const credited = await creditsCommand.run({}, {})
    expect(credited).toEqual(creditedModels())
    const text = creditsCommand.format(credited)
    expect(text).toMatch(/^4xNomos8kSC\s+Nomos 8k SC\s+Helaman\s+CC BY 4\.0$/m)
    expect(text).toContain('https://openmodeldb.info/models/4x-Nomos8kSC')
    expect(text).not.toContain('4x_NMKD-Siax_200k')
  })
})
