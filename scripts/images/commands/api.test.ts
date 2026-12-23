// @vitest-environment node
import { describe, expect, it } from 'vitest'

import { CliUsageError } from '../cli.ts'
import { apiKeyCreateCommand, apiKeyListCommand } from './api-key.ts'
import { apiDocumentCommand } from './api.ts'

describe('api document', () => {
  it('takes no arguments', () => {
    expect(apiDocumentCommand.parse([])).toEqual({ kind: 'run', options: {} })
    expect(() => apiDocumentCommand.parse(['extra'])).toThrow(CliUsageError)
  })

  it('prints the same document as the website gives', async () => {
    const document = await apiDocumentCommand.run({}, {})
    expect(document.info.title).toBe('Lemonify')
    expect(document.paths).toHaveProperty('/openapi.json')
    expect(JSON.parse(apiDocumentCommand.format(document))).toEqual(document)
  })
})

describe('api-key', () => {
  it('makes a read only key unless told otherwise', () => {
    expect(apiKeyCreateCommand.parse(['Script'])).toMatchObject({
      options: { name: 'Script', access: 'read' },
    })
    expect(
      apiKeyCreateCommand.parse(['Script', '--access', 'full']),
    ).toMatchObject({ options: { access: 'full' } })
    expect(() =>
      apiKeyCreateCommand.parse(['Script', '--access', 'admin']),
    ).toThrow()
  })

  it('says so when there are none', () => {
    expect(apiKeyListCommand.format({ keys: [] })).toBe('You have no API keys.')
  })
})
