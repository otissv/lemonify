import type { Knex } from 'knex'

import { schema } from './20261127000100-schema.ts'
import { inputLayerMigration } from './20261128000100-input-layer.ts'
import { workflowOperandsMigration } from './20261128000200-workflow-operands.ts'
import { strokesMigration } from './20261130000100-strokes.ts'
import { pixelLayerMigration } from './20261205000100-pixel-layer.ts'
import { portraitDepthsMigration } from './20261212000100-portrait-depths.ts'
import { ranOnCpuMigration } from './20261213000100-ran-on-cpu.ts'
import { sourceEmbeddingsMigration } from './20261214000100-source-embeddings.ts'
import { sourceCaptionsMigration } from './20261214000200-source-captions.ts'
import { sourceTextsMigration } from './20261214000300-source-texts.ts'
import { lutsMigration } from './20261219000100-luts.ts'
import { standardLutsMigration } from './20261219000200-standard-luts.ts'
import { standardLutCatalogueMigration } from './20261220000100-standard-lut-catalogue.ts'
import { requestIdsMigration } from './20261222000100-request-ids.ts'
import { idempotencyKeysMigration } from './20261222000200-idempotency-keys.ts'
import { jobSeenMigration } from './20261222000300-job-seen.ts'
import { documentListMigration } from './20261222000400-document-list.ts'
import { databaseIdentityMigration } from './20261223000100-database-identity.ts'
import { workflowListMigration } from './20261223000200-workflow-list.ts'
import { jobListMigration } from './20261223000300-job-list.ts'
import { imageListMigration } from './20261224000100-image-list.ts'
import { lutListMigration } from './20261224000200-lut-list.ts'
import { resultListMigration } from './20261224000300-result-list.ts'
import { apiKeysMigration } from './20261224000400-api-keys.ts'
import { agentsMigration } from './20261225000100-agents.ts'
import { jobEndsMigration } from './20261226000100-job-ends.ts'
import { alertsMigration } from './20261226000200-alerts.ts'
import { activityMigration } from './20261226000300-activity.ts'
import { webhooksMigration } from './20261226000400-webhooks.ts'
import { lutRecipesMigration } from './20261227000100-lut-recipes.ts'
import { lutCopiesMigration } from './20261227000200-lut-copies.ts'

export type Migration = {
  name: string
  up: (database: Knex) => Promise<void>
  down: (database: Knex) => Promise<void>
}

/** Every schema change, oldest first. Add new ones at the end, never edit old ones. */
export const MIGRATIONS: readonly Migration[] = [
  schema,
  inputLayerMigration,
  workflowOperandsMigration,
  strokesMigration,
  pixelLayerMigration,
  portraitDepthsMigration,
  ranOnCpuMigration,
  sourceEmbeddingsMigration,
  sourceCaptionsMigration,
  sourceTextsMigration,
  lutsMigration,
  standardLutsMigration,
  standardLutCatalogueMigration,
  requestIdsMigration,
  idempotencyKeysMigration,
  jobSeenMigration,
  documentListMigration,
  databaseIdentityMigration,
  workflowListMigration,
  jobListMigration,
  imageListMigration,
  lutListMigration,
  resultListMigration,
  apiKeysMigration,
  agentsMigration,
  jobEndsMigration,
  alertsMigration,
  activityMigration,
  webhooksMigration,
  lutRecipesMigration,
  lutCopiesMigration,
]
