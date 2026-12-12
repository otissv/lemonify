import type { Knex } from 'knex'
import { z } from 'zod'

import { DepthQuotaError } from '../document-dao.ts'
import type { NewDepths } from '../document-dao.ts'

/** Drops the document's depths that neither its pipeline nor its Edit history names (AI tools decision 40). */
const UNNAMED_DEPTHS = `
  delete from portrait_depths
    where document_id = :documentId
    and digest not in (
      select jsonb_path_query(pipeline, 'lax $.**.depth.digest') #>> '{}'
        from documents where id = :documentId
      union
      select jsonb_path_query(patch, 'lax $.**.depth.digest') #>> '{}'
        from history_entries where document_id = :documentId
    )`

const DepthBytesSchema = z.object({
  total: z.union([z.string(), z.number()]).nullable(),
})

/** How many bytes of depths the owner keeps, in all their documents. */
export async function ownerDepthBytes(
  database: Knex,
  ownerId: string,
): Promise<number> {
  const row = await database('portrait_depths')
    .where({ owner_id: ownerId })
    .sum({ total: 'bytes' })
    .first()
  return Number(DepthBytesSchema.parse(row).total ?? 0)
}

/** Stores the depths (one already stored is left as it was), drops what the document no longer names, and checks the owner's limit; a failed check rolls the whole transaction back. */
export async function storeDepths(
  trx: Knex.Transaction,
  documentId: string,
  ownerId: string,
  added: NewDepths,
): Promise<void> {
  if (added.depths.length > 0) {
    await trx('portrait_depths')
      .insert(
        added.depths.map(({ digest, png }) => ({
          document_id: documentId,
          digest,
          owner_id: ownerId,
          png: Buffer.from(png),
          bytes: png.byteLength,
        })),
      )
      .onConflict(['document_id', 'digest'])
      .ignore()
  }
  const held = await trx('portrait_depths')
    .where({ document_id: documentId })
    .first(trx.raw('1 as held'))
  if (held === undefined) return
  await trx.raw(UNNAMED_DEPTHS, { documentId })
  if (added.depths.length === 0) return
  if ((await ownerDepthBytes(trx, ownerId)) > added.byteLimit)
    throw new DepthQuotaError(added.byteLimit)
}

const PngRowSchema = z.object({ png: z.instanceof(Buffer) })

function pngOf(row: unknown): Uint8Array | null {
  if (row === undefined) return null
  return new Uint8Array(PngRowSchema.parse(row).png)
}

/** Whether any of the owner's documents keeps the depth. */
export async function ownerHasDepth(
  database: Knex,
  ownerId: string,
  digest: string,
): Promise<boolean> {
  const row = await database('portrait_depths')
    .where({ owner_id: ownerId, digest })
    .first(database.raw('1 as held'))
  return row !== undefined
}

/** One of the document's depths, or null when it keeps none with that digest. */
export async function documentDepth(
  database: Knex,
  documentId: string,
  digest: string,
): Promise<Uint8Array | null> {
  return pngOf(
    await database('portrait_depths')
      .where({ document_id: documentId, digest })
      .first('png'),
  )
}

/** One of the owner's depths, from whichever of their documents keeps it. */
export async function ownerDepth(
  database: Knex,
  ownerId: string,
  digest: string,
): Promise<Uint8Array | null> {
  return pngOf(
    await database('portrait_depths')
      .where({ owner_id: ownerId, digest })
      .orderBy('document_id', 'asc')
      .first('png'),
  )
}
