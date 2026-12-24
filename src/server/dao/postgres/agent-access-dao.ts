import type { Knex } from 'knex'
import { z } from 'zod'

import { DataIntegrityError } from '../../errors.ts'
import type {
  AgentAccessDao,
  AgentRecord,
  NewApproval,
} from '../agent-access-dao.ts'

type AgentRow = {
  id: string
  userId: string
  clientId: string
  name: string | null
  scopes: string
  createdAt: string
  lastUsedAt: string | null
}

const UNREADABLE = 'What an agent may do could not be read.'
const ScopesSchema = z.array(z.string())

function parseScopes(text: string): string[] {
  try {
    return ScopesSchema.parse(JSON.parse(text))
  } catch (error) {
    throw new DataIntegrityError(UNREADABLE, { cause: error })
  }
}

function toRecord(row: AgentRow): AgentRecord {
  return {
    id: row.id,
    ownerId: row.userId,
    name: row.name ?? row.clientId,
    address: row.clientId,
    scopes: parseScopes(row.scopes),
    approvedAt: row.createdAt,
    lastUsedAt: row.lastUsedAt,
  }
}

/** Reads and changes Better Auth's own tables, whose names and columns it chose. */
export class PostgresAgentAccessDao implements AgentAccessDao {
  readonly #database: Knex

  constructor(database: Knex) {
    this.#database = database
  }

  async listByOwner(ownerId: string): Promise<AgentRecord[]> {
    const rows: AgentRow[] = await this.#agents()
      .where({ 'consent.userId': ownerId })
      .orderBy('consent.createdAt', 'desc')
      .orderBy('consent.id', 'desc')
    return rows.map(toRecord)
  }

  async find(ownerId: string, address: string): Promise<AgentRecord | null> {
    const row: AgentRow | undefined = await this.#agents()
      .where({ 'consent.userId': ownerId, 'consent.clientId': address })
      .first()
    return row === undefined ? null : toRecord(row)
  }

  async approve(approval: NewApproval): Promise<AgentRecord> {
    const { id, ownerId, address, scopes, resource, now } = approval
    await this.#database('oauthConsent')
      .insert({
        id,
        userId: ownerId,
        clientId: address,
        scopes: JSON.stringify(scopes),
        resources: JSON.stringify([resource]),
        requestedUserInfoClaims: JSON.stringify([]),
        createdAt: now,
        updatedAt: now,
      })
      .onConflict(['userId', 'clientId'])
      .merge(['scopes', 'resources', 'updatedAt'])
    const record = await this.find(ownerId, address)
    if (record === null) throw new Error('The approval was not kept.')
    return record
  }

  async markUsed(id: string, usedAt: string): Promise<void> {
    await this.#database('oauthConsent')
      .where({ id })
      .update({ lastUsedAt: usedAt })
  }

  async remove(ownerId: string, id: string): Promise<AgentRecord | null> {
    return this.#database.transaction(async (trx) => {
      const agent: AgentRow | undefined = await this.#agents(trx)
        .where({ 'consent.id': id, 'consent.userId': ownerId })
        .first()
      if (agent === undefined) return null
      const gone = await trx('oauthConsent')
        .where({ id, userId: ownerId })
        .delete()
      if (gone === 0) return null
      const tokens = { userId: ownerId, clientId: agent.clientId }
      await trx('oauthAccessToken').where(tokens).delete()
      await trx('oauthRefreshToken').where(tokens).delete()
      return toRecord(agent)
    })
  }

  async sweep(now: string, unusedSince: string): Promise<number> {
    let gone = 0
    for (const table of [
      'oauthAccessToken',
      'oauthRefreshToken',
      'oauthClientAssertion',
    ]) {
      gone += await this.#database(table).where('expiresAt', '<', now).delete()
    }
    gone += await this.#database('oauthClient')
      .where('updatedAt', '<', unusedSince)
      .whereNotExists((query) =>
        query
          .select('id')
          .from('oauthConsent')
          .whereRaw('?? = ??', [
            'oauthConsent.clientId',
            'oauthClient.clientId',
          ]),
      )
      .delete()
    return gone
  }

  #agents(database = this.#database): Knex.QueryBuilder {
    return database({ consent: 'oauthConsent' })
      .join({ client: 'oauthClient' }, 'client.clientId', 'consent.clientId')
      .select(
        'consent.id',
        'consent.userId',
        'consent.clientId',
        'client.name',
        'consent.scopes',
        'consent.createdAt',
        'consent.lastUsedAt',
      )
  }
}
