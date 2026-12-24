import { z } from 'zod'

import { DELETED_KINDS } from '@/features/activity/activity'
import type { DeletedKind } from '@/features/activity/activity'
import { KeyAccess } from '@/features/api-keys/api-key'
import { IMAGE_SORTS } from '@/features/sources/image-requests'

import { MOST_DELETED } from '../../services/agent-deletions-service.ts'
import { defineTool } from '../agent-tool.ts'
import { imageFacts } from '../agent-views.ts'
import { pageFields, pageQuery } from './fields.ts'

/** The largest file an agent can send, before base64 makes it a third longer. */
export const MAX_IMAGE_BYTES = 10 * 1024 * 1024
const BASE64_CHARACTERS_PER_3_BYTES = 4
const MAX_IMAGE_CHARACTERS =
  Math.ceil(MAX_IMAGE_BYTES / 3) * BASE64_CHARACTERS_PER_3_BYTES

const findImages = defineTool({
  name: 'find_images',
  title: 'Find images',
  description:
    'Lists the images of the person’s library, or searches them by file name, caption, the text in them, and what they show, such as "a dog on a beach".',
  access: KeyAccess.Read,
  input: z.object({
    search: z.string().default('').describe('All images when empty.'),
    sort: z.enum(IMAGE_SORTS).default('newest'),
    ...pageFields,
  }),
  async run({ actor, handlers, signal }, { search, sort, ...page }) {
    const images: unknown[] = []
    const query = { sort, ...pageQuery(page) }
    if (search.trim() === '') {
      const found = await handlers.images.list({ actor, query })
      for (const image of found.items) images.push(imageFacts(image))
      return { data: { images, total: found.total, next: found.next } }
    }
    const found = await handlers.search.find({
      actor,
      query: { ...query, q: search },
      signal,
    })
    for (const { image, by } of found.items) {
      images.push({ ...imageFacts(image), foundBy: by })
    }
    const { total, next, notice } = found
    return {
      data: { images, total, next, ...(notice === null ? {} : { notice }) },
    }
  },
})

const addImage = defineTool({
  name: 'add_image',
  title: 'Add an image',
  description:
    'Adds an image file to the person’s library. For small files only; ask the person to upload a large one on the website.',
  access: KeyAccess.Full,
  work: 'upload',
  isRepeatable: true,
  input: z.object({
    fileName: z.string().min(1).describe('Such as logo.png.'),
    data: z
      .base64()
      .min(1)
      .max(MAX_IMAGE_CHARACTERS)
      .describe('The file in base64, at most 10 MB before encoding.'),
  }),
  async run({ actor, handlers }, input) {
    const image = await handlers.images.add({ actor, ...input })
    return { data: imageFacts(image) }
  },
})

const findLuts = defineTool({
  name: 'find_luts',
  title: 'Find LUTs',
  description:
    'Lists LUTs, which give a picture a colour look: the person’s own, or the standard ones. Use one in a lut step.',
  access: KeyAccess.Read,
  input: z.object({
    from: z.enum(['own', 'standard']).default('standard'),
    search: z.string().default('').describe('Words in the name.'),
    ...pageFields,
  }),
  async run({ actor, handlers }, { from, search, ...page }) {
    const query = { q: search, sort: 'name', ...pageQuery(page) }
    const { items, next } = await (from === 'own'
      ? handlers.luts.own({ actor, query })
      : handlers.luts.standard({ actor, query }))
    return { data: { luts: items, next } }
  },
})

const NOUNS: Record<DeletedKind, readonly [one: string, many: string]> = {
  document: ['document', 'documents'],
  workflow: ['workflow', 'workflows'],
  run: ['workflow run and its images', 'workflow runs and their images'],
  image: ['library image', 'library images'],
  lut: ['LUT', 'LUTs'],
  result: ['result', 'results'],
}

const deleteItems = defineTool({
  name: 'delete',
  title: 'Delete',
  description:
    'Deletes documents, workflows, runs, library images, LUTs or results, for good. The person is asked first, and nothing is deleted unless they agree. An image or LUT something uses is left.',
  access: KeyAccess.Full,
  costOf: ({ ids }) => ids.length,
  input: z.object({
    kind: z.enum(DELETED_KINDS),
    ids: z.array(z.string().min(1)).min(1).max(MOST_DELETED),
  }),
  async question({ actor, handlers }, body) {
    const { kind, items } = await handlers.deletions.named({ actor, body })
    const names: string[] = []
    for (const { name } of items) names.push(`“${name}”`)
    const [one, many] = NOUNS[kind]
    const what =
      items.length === 1 ? `this ${one}` : `these ${items.length} ${many}`
    return `Delete ${what} for good? ${names.join(', ')}`
  },
  async run({ actor, handlers }, body) {
    return { data: await handlers.deletions.delete({ actor, body }) }
  },
})

export const LIBRARY_TOOLS = [findImages, addImage, findLuts, deleteItems]
