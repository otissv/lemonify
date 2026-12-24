// @vitest-environment node
import { describe, expect, it } from 'vitest'

import { connectDatabase } from '../../src/server/compose/database.ts'
import { loadConfig } from '../../src/server/config/config.ts'
import { cli, setUpFlowFolders } from './flow-test-kit.ts'

setUpFlowFolders()

const HELPER = 'https://agent.example/client.json'
const APPROVED_AT = '2026-01-01T00:00:00.000Z'

/** What Better Auth keeps once a person approved an agent on the website. */
async function approveOnWebsite(): Promise<void> {
  const database = await connectDatabase(loadConfig(process.env).database)
  const owner = await database('user').first('id')
  await database('oauthClient').insert({
    id: 'c1',
    clientId: HELPER,
    name: 'Helper',
    redirectUris: JSON.stringify(['https://agent.example/callback']),
  })
  await database('oauthConsent').insert({
    id: 'a1',
    clientId: HELPER,
    userId: owner.id,
    scopes: JSON.stringify(['read', 'write', 'offline_access']),
    createdAt: APPROVED_AT,
    updatedAt: APPROVED_AT,
  })
  await database.destroy()
}

describe('agents on the command line', () => {
  it('lists the ones approved on the website, and removes them', async () => {
    expect(await cli('agent', 'list')).toEqual({ agents: [] })
    await approveOnWebsite()
    expect(await cli('agent', 'list')).toEqual({
      agents: [
        {
          id: 'a1',
          name: 'Helper',
          address: HELPER,
          access: 'full',
          approvedAt: APPROVED_AT,
          lastUsedAt: null,
        },
      ],
    })
    expect(await cli('agent', 'remove', 'a1')).toEqual({ removed: 'a1' })
    expect(await cli('agent', 'list')).toEqual({ agents: [] })
    await expect(cli('agent', 'remove', 'a1')).rejects.toMatchObject({
      code: 'not_found',
    })
  })

  it('does not approve an address on this machine, which it never reads', async () => {
    await expect(
      cli('agent', 'approve', 'https://localhost/client.json'),
    ).rejects.toMatchObject({ code: 'not_found' })
    await expect(
      cli('agent', 'approve', 'http://agent.example/client.json'),
    ).rejects.toMatchObject({ code: 'invalid_input' })
  })
})
