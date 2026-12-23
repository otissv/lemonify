// @vitest-environment node
import { describe, expect, it } from 'vitest'

import type {
  ApiKeyView,
  MadeApiKey,
} from '../../src/features/api-keys/api-key.ts'
import { apiKeyCreateCommand } from './commands/api-key.ts'
import { cli, setUpFlowFolders } from './flow-test-kit.ts'

setUpFlowFolders()

describe('API keys on the command line', () => {
  it('are made with the key shown once, listed and cancelled', async () => {
    const { key } = await cli<{ key: MadeApiKey }>(
      'api-key',
      'create',
      'Backup script',
    )
    expect(key).toMatchObject({ name: 'Backup script', access: 'read' })
    const { token, ...listed } = key
    expect(token).toMatch(/^lemonify_/)
    expect(await cli('api-key', 'list')).toEqual({ keys: [listed] })

    await cli('api-key', 'create', 'Sync', '--access', 'full')
    const { keys } = await cli<{ keys: ApiKeyView[] }>('api-key', 'list')
    expect(keys.map(({ access }) => access)).toEqual(['full', 'read'])

    expect(await cli('api-key', 'cancel', key.id)).toEqual({
      cancelled: key.id,
    })
    await expect(cli('api-key', 'cancel', key.id)).rejects.toMatchObject({
      code: 'not_found',
    })
    await expect(cli('api-key', 'create', ' ')).rejects.toThrow(
      'Give the key a name.',
    )
  })
})

describe('api-key create', () => {
  it('prints the key first, and that it cannot be shown again', () => {
    const text = apiKeyCreateCommand.format({
      key: {
        id: 'k1',
        name: 'Script',
        access: 'read',
        start: 'lemonify_abcd',
        createdAt: '2026-01-01T00:00:00.000Z',
        lastUsedAt: null,
        token: 'lemonify_abcdefg',
      },
    })
    expect(text.split('\n')[0]).toBe('lemonify_abcdefg')
    expect(text).toContain('cannot be shown again')
  })
})
