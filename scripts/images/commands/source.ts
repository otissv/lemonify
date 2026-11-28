import { createReadStream } from 'node:fs'
import { stat } from 'node:fs/promises'
import path from 'node:path'

import { z } from 'zod'

import { ValidationError } from '../../../src/server/errors.ts'
import {
  MAX_SOURCES_PER_DELETE,
  toSourceSummary,
} from '../../../src/server/services/source-service.ts'
import { defineAppCommand } from '../app-command.ts'

export const sourceAddCommand = defineAppCommand({
  name: 'source add',
  summary: 'Upload an image from disk as a source',
  synopsis: '<path>',
  help: `Uploads the image at <path> (PNG, JPEG, WebP, AVIF or GIF) as a source and
prints it. A source is kept exactly as uploaded; documents and workflows refer
to it by id. Uploading the same image again returns the same source.`,
  shape: { path: z.string().min(1) },
  positionals: ['path'],
  async run({ app, actor, options }) {
    const file = path.resolve(options.path)
    const info = await stat(file).catch(() => undefined)
    if (info === undefined || !info.isFile()) {
      throw new ValidationError('That file does not exist.')
    }
    const source = await app.sources.upload(
      actor,
      createReadStream(file),
      path.basename(file),
    )
    return { source: toSourceSummary(source) }
  },
})

export const sourceListCommand = defineAppCommand({
  name: 'source list',
  summary: 'List your sources',
  synopsis: '',
  help: 'Lists your uploaded images, newest first.',
  shape: {},
  async run({ app, actor }) {
    const sources = await app.sources.list(actor)
    return { sources: sources.map(toSourceSummary) }
  },
})

export const sourceUsageCommand = defineAppCommand({
  name: 'source usage',
  summary: 'List the documents and workflows that use a source',
  synopsis: '<id>',
  help: `Lists your documents and workflows that use the source now: a document as
its image, a layer or a second image in a step; a workflow as an input image or
in its pipeline. A source is deleted only when this list is empty. Past runs
keep their own copy of the workflow they ran, so they are not listed.`,
  shape: { id: z.string().min(1) },
  positionals: ['id'],
  async run({ app, actor, options }) {
    return { users: await app.sources.usage(actor, options.id) }
  },
})

export const sourceDeleteCommand = defineAppCommand({
  name: 'source delete',
  summary: 'Delete sources nothing uses',
  synopsis: '<id> [<id>…]',
  help: `Deletes each source, at most ${MAX_SOURCES_PER_DELETE} at once. A source that a
document or a workflow uses (see \`source usage\`), or that is not yours, is
refused with the reason; the others are still deleted. Prints the ids deleted
and each refusal, and exits with the code of the first refusal (3 not found,
4 in use), or 0 when every source was deleted.`,
  shape: {
    ids: z.array(z.string().min(1)).min(1).max(MAX_SOURCES_PER_DELETE),
  },
  variadic: 'ids',
  async run({ app, actor, options }) {
    return app.sources.deleteMany(actor, options.ids)
  },
  failure: (result) => result.refused[0]?.kind,
})
