import { createReadStream } from 'node:fs'
import { stat } from 'node:fs/promises'
import path from 'node:path'

import { z } from 'zod'

import { ValidationError } from '../../../src/server/errors.ts'
import {
  MAX_SOURCES_PER_DELETE,
  toSourceSummary,
} from '../../../src/server/services/source-service.ts'
import { MAX_SEARCH_TEXT_LENGTH } from '../../../src/server/jobs/job-types.ts'
import {
  MAX_MATCHES,
  MEANING_MARGIN,
  toSearchView,
} from '../../../src/server/services/search-service.ts'
import { MAX_CAPTION_LENGTH } from '../../../src/features/sources/caption.ts'
import { defineAppCommand } from '../app-command.ts'
import { withWorkers } from '../job-workers.ts'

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

export const sourceSearchCommand = defineAppCommand({
  name: 'source search',
  summary: 'Find your sources by file name and by meaning',
  synopsis: '<text>',
  help: `Finds your images whose file name holds every word of <text>, then those
whose picture is close to <text> in meaning, worked out by the SigLIP 2 model on
the CPU (AI tools decisions 77 to 82), and those whose caption holds every word
(decision 90). Name matches come first, then caption matches, each newest first;
meaning matches follow, closest first: those scoring within ${MEANING_MARGIN} of the best
one, at most ${MAX_MATCHES}. Each match has "by" ("name", "caption" or "meaning") and, for a meaning
match, its "score" (1 at best). "waiting" is how many images are not worked out
yet and so cannot be found by meaning; "notice" says why meaning matches are
missing, when they are. <text> is 1 to ${MAX_SEARCH_TEXT_LENGTH} characters.`,
  shape: { text: z.string().min(1).max(MAX_SEARCH_TEXT_LENGTH) },
  positionals: ['text'],
  async run({ app, actor, options }) {
    return toSearchView(
      await withWorkers(app, () => app.search.search(actor, options.text)),
      toSourceSummary,
    )
  },
})

export const sourceSimilarCommand = defineAppCommand({
  name: 'source similar',
  summary: 'List your sources most like one source',
  synopsis: '<id>',
  help: `Lists your other images closest in meaning to the source, closest first, at
most ${MAX_MATCHES} (AI tools decision 83), each with its "score" (1 at best). It runs no
model: it compares the numbers kept for each image. Fails while
the source is still waiting to be worked out (exit code 7) or could not be read
(exit code 4).`,
  shape: { id: z.string().min(1) },
  positionals: ['id'],
  async run({ app, actor, options }) {
    return toSearchView(
      await app.search.similar(actor, options.id),
      toSourceSummary,
    )
  },
})

export const sourceCaptionCommand = defineAppCommand({
  name: 'source caption',
  summary: "Show a source's caption, or write your own",
  synopsis: '<id> [<text>]',
  help: `Prints the source's caption (AI tools decisions 85 to 90): "state" is
"waiting" until the Florence-2 base model on the CPU workers has captioned it,
"none" when the model could not read it or found nothing in it to name, and
"written" when it has a caption; "writtenBy" says whether the model ("model")
or you ("person") wrote it. With <text>, keeps <text> as the caption instead
(1 to ${MAX_CAPTION_LENGTH} characters, quoted as one argument); the model never
writes over a caption you wrote. The caption is written into exports as their
alt text and is matched by \`source search\`.`,
  shape: {
    id: z.string().min(1),
    text: z.string().min(1).max(MAX_CAPTION_LENGTH).optional(),
  },
  positionals: ['id', 'text'],
  async run({ app, actor, options }) {
    if (options.text === undefined)
      return app.captions.caption(actor, options.id)
    return app.captions.write(actor, options.id, options.text)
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
