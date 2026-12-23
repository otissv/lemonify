import { z } from 'zod'

import { describedInput, idParams } from '@/features/api/described'
import { endpoint } from '@/features/api/endpoint'
import { fileAnswerSchema, fileBodySchema } from '@/features/api/file-body'
import { sourceSummarySchema } from '@/features/documents/document'
import { lookUpQuerySchema } from '@/features/lists/selection'
import { namedItemSchema } from '@/features/pipeline/named-item'
import { captionViewSchema } from '@/features/sources/caption'
import { deletedImagesSchema } from '@/features/sources/deleted-images'
import {
  captionChangeSchema,
  imageListQuerySchema,
  imageSearchQuerySchema,
  imageSelectionSchema,
} from '@/features/sources/image-requests'
import { pictureTextViewSchema } from '@/features/sources/picture-text'
import {
  imagePageSchema,
  imageSearchPageSchema,
  searchWaitingSchema,
  similarImagesSchema,
} from '@/features/sources/search-match'

const IMAGES = { inputStructure: 'detailed', tags: ['Images'] } as const
const CREATED = { successStatus: 201 } as const

export const imagesContract = {
  list: endpoint(
    {
      ...IMAGES,
      method: 'GET',
      path: '/images',
      summary: 'A page of the images in your library',
      description: 'Sorted by newest, oldest, name or largest.',
    },
    ['invalid_input', 'invalid_cursor'],
  )
    .input(z.object({ query: describedInput(imageListQuerySchema) }))
    .output(imagePageSchema),
  upload: endpoint(
    {
      ...IMAGES,
      ...CREATED,
      method: 'POST',
      path: '/images',
      summary: 'Adds an image to your library',
      description:
        'Send the file as the body, with its own type as the Content-Type and its name, percent-encoded, in X-File-Name. PNG, JPEG, WebP, AVIF and GIF are taken. The same image sent again is the one you have.',
      kind: 'upload',
    },
    ['invalid_input', 'limit_reached'],
  )
    .input(
      z.object({
        headers: z.looseObject({
          'content-type': z.string(),
          'x-file-name': z.string(),
          'content-length': z.string().optional(),
        }),
        body: fileBodySchema,
      }),
    )
    .output(sourceSummarySchema),
  search: endpoint(
    {
      ...IMAGES,
      method: 'GET',
      path: '/images/search',
      summary: 'A page of what a search of your library finds',
      description:
        'Images whose file name holds every word of q come first, then those whose caption does, then those whose read text does, each sorted as asked, and last those close to q in meaning, closest first. total counts them all, and waiting those that cannot be found by meaning yet. With meaning=false it finds by words alone, at once.',
    },
    ['invalid_input', 'invalid_cursor'],
  )
    .input(z.object({ query: describedInput(imageSearchQuerySchema) }))
    .output(imageSearchPageSchema),
  searchWaiting: endpoint({
    ...IMAGES,
    method: 'GET',
    path: '/images/search/waiting',
    summary: 'How many of your images cannot be found by meaning yet',
  }).output(searchWaitingSchema),
  lookUp: endpoint(
    {
      ...IMAGES,
      method: 'GET',
      path: '/images/look-up',
      summary: 'Images by id, at most 100',
      description:
        'Give the ids with commas between them. An image that does not exist is left out.',
    },
    ['invalid_input'],
  )
    .input(z.object({ query: describedInput(lookUpQuerySchema) }))
    .output(z.array(sourceSummarySchema)),
  delete: endpoint(
    {
      ...IMAGES,
      method: 'POST',
      path: '/images/delete',
      summary: 'Deletes images nothing uses',
      description:
        'Name the images in ids, or send all to delete every image q finds, or the whole library without q, but for those in except. An image that a document or workflow uses is left, and the first 100 of those are given with the reason.',
    },
    ['invalid_input', 'selection_changed'],
  )
    .input(z.object({ body: describedInput(imageSelectionSchema) }))
    .output(deletedImagesSchema),
  get: endpoint(
    {
      ...IMAGES,
      method: 'GET',
      path: '/images/{id}',
      summary: 'An image: its file name, type and size',
    },
    ['not_found'],
  )
    .input(z.object({ params: idParams }))
    .output(sourceSummarySchema),
  file: endpoint(
    {
      ...IMAGES,
      method: 'GET',
      path: '/images/{id}/file',
      summary: 'The image as it was uploaded',
      kind: 'picture',
    },
    ['not_found'],
  )
    .input(z.object({ params: idParams }))
    .output(fileAnswerSchema),
  usage: endpoint(
    {
      ...IMAGES,
      method: 'GET',
      path: '/images/{id}/usage',
      summary: 'The documents and workflows that use an image now',
      description: 'An image can be deleted only when nothing uses it.',
    },
    ['not_found'],
  )
    .input(z.object({ params: idParams }))
    .output(z.array(namedItemSchema)),
  similar: endpoint(
    {
      ...IMAGES,
      method: 'GET',
      path: '/images/{id}/similar',
      summary: 'Your images most like one, closest first',
      description:
        'At most 50. It is unavailable while the image is still being prepared for search, and a conflict when the image could not be read.',
    },
    ['not_found', 'conflict'],
  )
    .input(z.object({ params: idParams }))
    .output(similarImagesSchema),
  caption: endpoint(
    {
      ...IMAGES,
      method: 'GET',
      path: '/images/{id}/caption',
      summary: 'An image’s caption, or that it waits for one',
    },
    ['not_found'],
  )
    .input(z.object({ params: idParams }))
    .output(captionViewSchema),
  writeCaption: endpoint(
    {
      ...IMAGES,
      method: 'PUT',
      path: '/images/{id}/caption',
      summary: 'Keeps your own caption of an image',
      description:
        'Name the revision of the caption the change was made on; it is null until you have written one. It is refused with out_of_date when you wrote another since. The model never writes over your caption.',
    },
    ['invalid_input', 'not_found', 'out_of_date'],
  )
    .input(
      z.object({ params: idParams, body: describedInput(captionChangeSchema) }),
    )
    .output(captionViewSchema),
  text: endpoint(
    {
      ...IMAGES,
      method: 'GET',
      path: '/images/{id}/text',
      summary: 'The text read in an image, or that it waits to be read',
    },
    ['not_found'],
  )
    .input(z.object({ params: idParams }))
    .output(pictureTextViewSchema),
}
