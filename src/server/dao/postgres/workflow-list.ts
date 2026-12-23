import type { Knex } from 'knex'

import type {
  WorkflowSort,
  WorkflowSummary,
} from '@/features/workflows/workflow-view'

import { ConflictError, NotFoundError } from '../../errors.ts'
import type { PageRequest } from '../../lists/page.ts'
import { STALE_WORKFLOW_DETAILS_MESSAGE, nameInUse } from '../workflow-dao.ts'
import type {
  WorkflowListItem,
  WorkflowListView,
  WorkflowRename,
} from '../workflow-dao.ts'
import { containing } from './containing.ts'
import { pageRows } from './page-rows.ts'
import { isUniqueViolation } from './postgres-errors.ts'

const MISSING = 'That workflow does not exist.'

const SORT_COLUMNS: Record<WorkflowSort, string> = {
  changed: 'updated_at',
  newest: 'created_at',
  name: 'name_key',
}

const SUMMARY_COLUMNS = [
  'id',
  'name',
  'revision',
  'details_revision',
  'updated_at',
] as const

type SummaryRow = {
  id: string
  name: string
  revision: number
  details_revision: number
  updated_at: string
}

function toSummary(row: SummaryRow): WorkflowSummary {
  return {
    id: row.id,
    name: row.name,
    revision: row.revision,
    detailsRevision: row.details_revision,
    updatedAt: row.updated_at,
  }
}

export async function workflowPage(
  database: Knex,
  ownerId: string,
  { search, sort }: WorkflowListView,
  request: PageRequest,
): Promise<WorkflowListItem[]> {
  const key = SORT_COLUMNS[sort]
  const query = database('workflows')
    .select(SUMMARY_COLUMNS)
    .select({ key })
    .where({ owner_id: ownerId })
  if (search !== '') query.whereILike('name', containing(search))
  const rows = await pageRows<SummaryRow & { key: string }>(
    query,
    { key, id: 'id' },
    request,
  )
  const items: WorkflowListItem[] = []
  for (const row of rows) items.push({ summary: toSummary(row), key: row.key })
  return items
}

export async function workflowNames(
  database: Knex,
  ownerId: string,
): Promise<string[]> {
  return database('workflows').where({ owner_id: ownerId }).pluck('name')
}

/** Runs a write of a name, saying in plain words when another workflow has it. */
export async function writingName<T>(write: () => Promise<T>): Promise<T> {
  try {
    return await write()
  } catch (error) {
    throw isUniqueViolation(error) ? nameInUse(error) : error
  }
}

export function renameWorkflowRow(
  database: Knex,
  { id, ownerId, expectedRevision, name, now }: WorkflowRename,
): Promise<WorkflowSummary> {
  return writingName(() =>
    database.transaction(async (trx) => {
      const held: { details_revision: number } | undefined = await trx(
        'workflows',
      )
        .where({ id, owner_id: ownerId })
        .forUpdate()
        .first('details_revision')
      if (held === undefined) throw new NotFoundError(MISSING)
      if (held.details_revision !== expectedRevision) {
        throw new ConflictError(STALE_WORKFLOW_DETAILS_MESSAGE, {
          code: 'out_of_date',
          field: 'detailsRevision',
        })
      }
      const [row]: SummaryRow[] = await trx('workflows')
        .where({ id })
        .update({
          name,
          details_revision: expectedRevision + 1,
          updated_at: now,
        })
        .returning(SUMMARY_COLUMNS)
      if (row === undefined) throw new NotFoundError(MISSING)
      return toSummary(row)
    }),
  )
}
