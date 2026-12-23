import { z } from 'zod'

import { MAX_DOCUMENTS_AT_ONCE } from '../../../src/server/services/chosen-images-service.ts'
import { defineAppCommand } from '../app-command.ts'
import { CHOSEN_HELP, CHOSEN_SYNOPSIS, withChosen } from './chosen-images.ts'
import { CHOSEN_FLAGS, CHOSEN_LIMIT, CHOSEN_SHAPE } from './chosen-items.ts'

export const documentCreateEachCommand = defineAppCommand({
  name: 'document create-each',
  summary: 'Create a document from each of several sources',
  synopsis: CHOSEN_SYNOPSIS,
  help: `Creates a document from each source, as \`document create <sourceId>\` does for
one, at most ${MAX_DOCUMENTS_AT_ONCE} at once, and prints them. When one of the sources does not
exist, none is created.

Options:
${CHOSEN_HELP}`,
  shape: CHOSEN_SHAPE,
  variadic: 'ids',
  flags: CHOSEN_FLAGS,
  async run({ app, actor, options }) {
    const documents = await withChosen(app, options, (images) =>
      app.chosenImages.makeDocuments(actor, { images }),
    )
    return { documents }
  },
})

export const workflowAddSourcesCommand = defineAppCommand({
  name: 'workflow add-sources',
  summary: 'Add sources to the ones a workflow runs on',
  synopsis: `<id> ${CHOSEN_SYNOPSIS}`,
  help: `Adds each source named, ${CHOSEN_LIMIT}, or with --all every source, to the
sources the workflow runs on, each once and as one step to undo. Prints the
workflow.

Options:
${CHOSEN_HELP}`,
  shape: { id: z.string().min(1), ...CHOSEN_SHAPE },
  positionals: ['id'],
  variadic: 'ids',
  flags: CHOSEN_FLAGS,
  async run({ app, actor, options }) {
    const { id, ...chosen } = options
    const workflow = await withChosen(app, chosen, async (images) => {
      const { revision } = await app.workflows.get(actor, id)
      return app.chosenImages.addToWorkflow(actor, id, { revision, images })
    })
    return { workflow }
  },
})
