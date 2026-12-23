import { z } from 'zod'

import { describedInput, idParams } from '@/features/api/described'
import { endpoint } from '@/features/api/endpoint'
import { fileAnswerSchema, fileBodySchema } from '@/features/api/file-body'
import { lookUpQuerySchema } from '@/features/lists/selection'
import { deletedLutsSchema } from '@/features/luts/deleted-luts'
import {
  lutFileQuerySchema,
  lutListQuerySchema,
  lutSelectionSchema,
  standardLutListQuerySchema,
} from '@/features/luts/lut-requests'
import { LutSummarySchema, lutPageSchema } from '@/features/luts/lut.schema'
import { LutCategorySchema } from '@/features/luts/standard-catalogue'
import { namedItemSchema } from '@/features/pipeline/named-item'

const LUTS = { inputStructure: 'detailed', tags: ['LUTs'] } as const
const CREATED = { successStatus: 201 } as const

export const lutsContract = {
  list: endpoint(
    {
      ...LUTS,
      method: 'GET',
      path: '/luts',
      summary: 'A page of the LUTs in your library',
      description:
        'q finds those whose name holds every word of it. Sorted by newest, oldest or name. total counts them all.',
    },
    ['invalid_input', 'invalid_cursor'],
  )
    .input(z.object({ query: describedInput(lutListQuerySchema) }))
    .output(lutPageSchema),
  import: endpoint(
    {
      ...LUTS,
      ...CREATED,
      method: 'POST',
      path: '/luts',
      summary: 'Adds a LUT to your library',
      description:
        'Send a .cube file, 1D or 3D, or a Hald PNG as the body, with its name, percent-encoded, in X-File-Name. The same LUT sent again is the one you have, and one that ships with Lemonify is the standard one.',
      kind: 'upload',
    },
    ['invalid_input', 'limit_reached'],
  )
    .input(
      z.object({
        headers: z.looseObject({
          'x-file-name': z.string(),
          'content-length': z.string().optional(),
        }),
        body: fileBodySchema,
      }),
    )
    .output(LutSummarySchema),
  standard: endpoint(
    {
      ...LUTS,
      method: 'GET',
      path: '/luts/standard',
      summary: 'A page of the LUTs that ship with Lemonify',
      description:
        'All of them, or those of a category or subcategory. q finds those whose name holds every word of it. Sorted by name, or by name_descending. Everyone can use them and nobody can delete them.',
    },
    ['invalid_input', 'invalid_cursor'],
  )
    .input(z.object({ query: describedInput(standardLutListQuerySchema) }))
    .output(lutPageSchema),
  categories: endpoint({
    ...LUTS,
    method: 'GET',
    path: '/luts/categories',
    summary: 'The categories the standard LUTs are filed under',
  }).output(z.array(LutCategorySchema)),
  lookUp: endpoint(
    {
      ...LUTS,
      method: 'GET',
      path: '/luts/look-up',
      summary: 'LUTs by id, at most 100, your own and standard ones',
      description:
        'Give the ids with commas between them. A LUT that does not exist is left out.',
    },
    ['invalid_input'],
  )
    .input(z.object({ query: describedInput(lookUpQuerySchema) }))
    .output(z.array(LutSummarySchema)),
  delete: endpoint(
    {
      ...LUTS,
      method: 'POST',
      path: '/luts/delete',
      summary: 'Deletes LUTs nothing uses',
      description:
        'Name the LUTs in ids, or send all to delete every one of yours q finds, or all of yours without q, but for those in except. A LUT that a document or workflow uses is left, and the first 100 of those are given with the reason.',
    },
    ['invalid_input', 'selection_changed'],
  )
    .input(z.object({ body: describedInput(lutSelectionSchema) }))
    .output(deletedLutsSchema),
  file: endpoint(
    {
      ...LUTS,
      method: 'GET',
      path: '/luts/{id}/file',
      summary: 'A LUT as a file',
      description:
        'With format, a .cube file or a 16-bit Hald PNG to save. Only a 3D LUT whose grid is a square number can be a Hald PNG. Without it, the LUT as Lemonify keeps it, which its drawing engines read.',
      kind: 'picture',
    },
    ['invalid_input', 'not_found'],
  )
    .input(
      z.object({ params: idParams, query: describedInput(lutFileQuerySchema) }),
    )
    .output(fileAnswerSchema),
  usage: endpoint(
    {
      ...LUTS,
      method: 'GET',
      path: '/luts/{id}/usage',
      summary: 'Your documents and workflows that use a LUT now',
      description: 'A LUT can be deleted only when nothing uses it.',
    },
    ['not_found'],
  )
    .input(z.object({ params: idParams }))
    .output(z.array(namedItemSchema)),
}
