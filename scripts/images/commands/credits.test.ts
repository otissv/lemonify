// @vitest-environment node
import { describe, expect, it } from 'vitest'

import { credits } from '../../../src/features/credits/credits.ts'
import { CliUsageError } from '../cli.ts'
import { creditsCommand } from './credits.ts'

describe('credits', () => {
  it('takes no arguments', () => {
    expect(creditsCommand.parse([])).toEqual({ kind: 'run', options: {} })
    expect(() => creditsCommand.parse(['extra'])).toThrow(CliUsageError)
  })

  it('lists the standard LUTs and models that need credit, as the Credits dialog does', async () => {
    const credited = await creditsCommand.run({}, {})
    expect(credited).toEqual(credits())
    const text = creditsCommand.format(credited)
    expect(text).toMatch(/^Q-DDL Color LUTs\s.*Q-DDL\s+CC BY 4\.0$/m)
    expect(text).toMatch(/^4xNomos8kSC\s+Nomos 8k SC\s+Helaman\s+CC BY 4\.0$/m)
    expect(text).toContain('https://openmodeldb.info/models/4x-Nomos8kSC')
    expect(text).toMatch(/^ {2}Changed: .*renamed and described/m)
    expect(text).not.toContain('4x_NMKD-Siax_200k')
  })
})
