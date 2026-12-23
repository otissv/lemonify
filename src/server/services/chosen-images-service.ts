import { summaryOf } from '@/features/documents/document'
import type { DocumentSummary } from '@/features/documents/document'
import {
  addImagesSchema,
  documentsFromImagesSchema,
  newRunSchema,
} from '@/features/sources/image-requests'
import { addInputsChange } from '@/features/workflows/workflow-edit'
import type { RunView } from '@/features/workflows/workflow-run'
import type { WorkflowView } from '@/features/workflows/workflow-view'

import type { SourceDao } from '../dao/source-dao.ts'
import type { Actor } from '../domain/actor.ts'
import { NotFoundError, ValidationError } from '../errors.ts'
import { checkedInput } from './checked-input.ts'
import type { DocumentService } from './document-service.ts'
import type { SearchService } from './search-service.ts'
import type { WorkflowService } from './workflow-service.ts'

/** The most documents one request makes. */
export const MAX_DOCUMENTS_AT_ONCE = 100

const BAD_CHOICE = 'Say which images.'
const NONE_FOUND = 'There are no such images.'
const MISSING = 'One of those images does not exist.'
const TOO_MANY = `Make at most ${MAX_DOCUMENTS_AT_ONCE} documents at once.`

export type ChosenImagesServiceDependencies = {
  sources: Pick<SourceDao, 'findMany'>
  /** Finds which images a request chose. */
  search: Pick<SearchService, 'chosen'>
  documents: Pick<DocumentService, 'create'>
  workflows: Pick<WorkflowService, 'get' | 'change' | 'run'>
}

/** What can be done with several images of the library at once, named or all that a search finds (decision 21 of the API design). Deleting them is the source service's own. */
export class ChosenImagesService {
  readonly #deps: ChosenImagesServiceDependencies

  constructor(deps: ChosenImagesServiceDependencies) {
    this.#deps = deps
  }

  /** Makes a document of each image, or of none when one is missing or they are too many. */
  async makeDocuments(
    actor: Actor,
    input: unknown,
    signal?: AbortSignal,
  ): Promise<DocumentSummary[]> {
    const { images } = checkedInput(
      documentsFromImagesSchema,
      input,
      BAD_CHOICE,
    )
    const { documents, search, sources } = this.#deps
    const ids = await search.chosen(actor, images, signal)
    if (ids.length === 0) throw new ValidationError(NONE_FOUND)
    if (ids.length > MAX_DOCUMENTS_AT_ONCE) throw new ValidationError(TOO_MANY)
    const known = await sources.findMany(actor.userId, ids)
    if (known.length < ids.length) throw new NotFoundError(MISSING)
    const made: DocumentSummary[] = []
    for (const id of ids) {
      made.push(summaryOf(await documents.create(actor, id)))
    }
    return made
  }

  /** Adds the images to the workflow's input images, each once, as one step to undo; nothing changes when it has them all. */
  async addToWorkflow(
    actor: Actor,
    workflowId: string,
    input: unknown,
    signal?: AbortSignal,
  ): Promise<WorkflowView> {
    const { images, revision } = checkedInput(
      addImagesSchema,
      input,
      BAD_CHOICE,
    )
    const { search, workflows } = this.#deps
    const workflow = await workflows.get(actor, workflowId)
    const ids = await search.chosen(actor, images, signal)
    const change = addInputsChange(workflow, ids)
    if (change === undefined) return workflow
    return workflows.change(actor, workflowId, revision, change)
  }

  /** Starts a run of the workflow on the images, which must be input images of it, or on all it has. */
  async run(
    actor: Actor,
    workflowId: string,
    input: unknown,
    signal?: AbortSignal,
  ): Promise<RunView> {
    const { images } = checkedInput(newRunSchema, input, BAD_CHOICE)
    const { search, workflows } = this.#deps
    if (images === undefined) return workflows.run(actor, workflowId)
    const sourceIds = await search.chosen(actor, images, signal)
    return workflows.run(actor, workflowId, { sourceIds })
  }
}
