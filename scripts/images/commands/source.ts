import { createReadStream } from 'node:fs'
import { stat } from 'node:fs/promises'
import path from 'node:path'

import { z } from 'zod'

import { ErrorKind, ValidationError } from '../../../src/server/errors.ts'
import { toSourceSummary } from '../../../src/server/services/source-summary.ts'
import { RefusedBecause } from '../../../src/features/sources/deleted-images.ts'
import { MAX_SEARCH_LENGTH } from '../../../src/features/lists/list-query.ts'
import {
  MAX_MATCHES,
  MEANING_MARGIN,
} from '../../../src/server/services/search-service.ts'
import { MAX_CAPTION_LENGTH } from '../../../src/features/sources/caption.ts'
import { defineAppCommand } from '../app-command.ts'
import { withWorkers } from '../job-workers.ts'
import { CHOSEN_HELP, CHOSEN_SYNOPSIS, withChosen } from './chosen-images.ts'
import { CHOSEN_FLAGS, CHOSEN_LIMIT, CHOSEN_SHAPE } from './chosen-items.ts'
import {
  PAGE_FLAGS,
  PAGE_SHAPE,
  PAGE_SYNOPSIS,
  pageHelp,
} from './list-flags.ts'

const SORTS = 'newest (the default), oldest, name or largest'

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
  summary: 'List your sources, a page at a time',
  synopsis: PAGE_SYNOPSIS,
  help: `Lists a page of your uploaded images. Prints total, how many you have in all,
and next and previous, the cursors of the pages beside it, or null at an end of
the list.

Options:
${pageHelp(SORTS)}`,
  shape: PAGE_SHAPE,
  flags: PAGE_FLAGS,
  async run({ app, actor, options }) {
    const { items, ...page } = await app.sources.list(actor, options)
    return { sources: items, ...page }
  },
})

export const sourceShowCommand = defineAppCommand({
  name: 'source show',
  summary: 'Show one source',
  synopsis: '<id>',
  help: "Prints the source's file name, type, size in bytes, width and height.",
  shape: { id: z.string().min(1) },
  positionals: ['id'],
  async run({ app, actor, options }) {
    return { source: await app.sources.summary(actor, options.id) }
  },
})

export const sourceSearchCommand = defineAppCommand({
  name: 'source search',
  summary: 'Find your sources by file name, caption, text and meaning',
  synopsis: `<text> [--words-only] ${PAGE_SYNOPSIS}`,
  help: `Lists a page of your images that <text> finds, 1 to ${MAX_SEARCH_LENGTH} characters. First come
those whose file name holds every word of it, then those whose caption does
(AI tools decision 90), then those whose read text does (decision 96), each in
the order of --sort. Last come those whose picture is close to it in meaning,
worked out by the SigLIP 2 model on the CPU (decisions 77 to 82), closest
first: those scoring within ${MEANING_MARGIN} of the best one, at most ${MAX_MATCHES}. Each match has
"by" ("name", "caption", "text" or "meaning") and, for a meaning match, its
"score" (1 at best). "total" is how many were found, and "waiting" how many
images are not worked out yet and so cannot be found by meaning; "notice" says
why meaning matches are missing, when they are.

Options:
  --words-only         Find by words alone, without running the model
${pageHelp(SORTS)}`,
  shape: {
    text: z.string(),
    wordsOnly: z.boolean().optional(),
    ...PAGE_SHAPE,
  },
  positionals: ['text'],
  flags: { 'words-only': { type: 'boolean' }, ...PAGE_FLAGS },
  async run({ app, actor, options: { text, wordsOnly = false, ...page } }) {
    const { items, ...found } = await withWorkers(app, () =>
      app.search.search(actor, {
        q: text,
        meaning: String(!wordsOnly),
        ...page,
      }),
    )
    return { matches: items, ...found }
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
    const { items, waiting } = await app.search.similar(actor, options.id)
    return { matches: items, waiting }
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
    const caption = await app.captions.caption(actor, options.id)
    if (options.text === undefined) return caption
    return app.captions.write(actor, options.id, {
      revision: caption.revision,
      text: options.text,
    })
  },
})

export const sourceTextCommand = defineAppCommand({
  name: 'source text',
  summary: 'Show the text read in a source',
  synopsis: '<id>',
  help: `Prints the text read in the source (AI tools decisions 92 to 96) by
PaddleOCR on the CPU workers, in the script you read in (see \`source
text-script\`), one line per line of text. "state" is "waiting" until it has
been read in your script, "none" when no text was found, and "read" when it
has text. While it waits after you changed script, "text" is what was read
before. The text is matched by \`source search\` and cannot be edited.`,
  shape: { id: z.string().min(1) },
  positionals: ['id'],
  async run({ app, actor, options }) {
    return app.texts.text(actor, options.id)
  },
  format: (view) =>
    view.text ??
    `(${view.state === 'waiting' ? 'waiting to be read' : 'no text'})`,
})

export const sourceTextScriptCommand = defineAppCommand({
  name: 'source text-script',
  summary: 'Show or choose the script text is read in',
  synopsis: '[<script>]',
  help: `Prints the script the text in your images is read in, and the scripts
you can choose, each with the languages it reads (AI tools decision 93).
Latin is the default. With <script>, reads in that script from now on: all
your images are read again in the background, and their old text is still
found by \`source search\` until then. A script's reader is downloaded the
first time anyone uses it.`,
  shape: { script: z.string().min(1).max(64).optional() },
  positionals: ['script'],
  async run({ app, actor, options }) {
    const held = await app.texts.script(actor)
    if (options.script === undefined) return held
    return app.texts.setScript(actor, {
      revision: held.updatedAt,
      script: options.script,
    })
  },
  format: ({ script, scripts }) =>
    scripts
      .map(
        ({ id, name, languages }) =>
          `${id === script ? '*' : ' '} ${id}  ${name}  ${languages}`,
      )
      .join('\n'),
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
  synopsis: CHOSEN_SYNOPSIS,
  help: `Deletes each source named, ${CHOSEN_LIMIT}, or with --all every source.
A source that a document or a workflow uses (see \`source usage\`), or that is
not yours, is refused; the others are still deleted. Prints how many were
deleted and refused, and the first refusals with their reasons, and exits with
the code of the first (3 not found, 4 in use), or 0 when every source was
deleted.

Options:
${CHOSEN_HELP}`,
  shape: CHOSEN_SHAPE,
  variadic: 'ids',
  flags: CHOSEN_FLAGS,
  async run({ app, actor, options }) {
    return withChosen(app, options, (images) =>
      app.sources.delete(actor, images),
    )
  },
  failure: ({ refusals: [first] }) => {
    if (first === undefined) return undefined
    return first.because === RefusedBecause.InUse
      ? ErrorKind.Conflict
      : ErrorKind.NotFound
  },
})
