import type { Knex } from 'knex'

import { type Through, activityEventSchema } from '@/features/activity/activity'
import type { ActivityEvent } from '@/features/activity/activity'

import { DataIntegrityError } from '../../errors.ts'
import type { PageRequest } from '../../lists/page.ts'
import type { ActivityDao, ActivityRecord } from '../activity-dao.ts'
import { pageRows } from './page-rows.ts'

type ActivityRow = {
  id: string
  owner_id: string
  event: string
  through: Through
  by_id: string | null
  by_name: string | null
  request_id: string | null
  created_at: string
}

const UNREADABLE = 'What was done could not be read.'

function parseEvent(text: string): ActivityEvent {
  try {
    return activityEventSchema.parse(JSON.parse(text))
  } catch (error) {
    throw new DataIntegrityError(UNREADABLE, { cause: error })
  }
}

function toRecord(row: ActivityRow): ActivityRecord {
  const { by_id: id, by_name: name } = row
  return {
    id: row.id,
    ownerId: row.owner_id,
    event: parseEvent(row.event),
    through: row.through,
    by: id === null || name === null ? null : { id, name },
    requestId: row.request_id,
    at: row.created_at,
  }
}

export class PostgresActivityDao implements ActivityDao {
  readonly #database: Knex

  constructor(database: Knex) {
    this.#database = database
  }

  async insert(record: ActivityRecord): Promise<void> {
    await this.#database('activity').insert({
      id: record.id,
      owner_id: record.ownerId,
      event: JSON.stringify(record.event),
      through: record.through,
      by_id: record.by?.id ?? null,
      by_name: record.by?.name ?? null,
      request_id: record.requestId,
      created_at: record.at,
    })
  }

  async listPage(
    ownerId: string,
    request: PageRequest,
  ): Promise<ActivityRecord[]> {
    const rows = await pageRows<ActivityRow>(
      this.#database('activity').where({ owner_id: ownerId }),
      { key: 'created_at', id: 'id' },
      request,
    )
    return rows.map(toRecord)
  }

  async deleteBefore(cutoff: string): Promise<number> {
    return this.#database('activity').where('created_at', '<', cutoff).delete()
  }
}
