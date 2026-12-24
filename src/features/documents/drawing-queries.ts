import { queryOptions } from '@tanstack/react-query'
import type { Query, QueryClient } from '@tanstack/react-query'

import {
  getDrawing,
  getDrawingPart,
} from '@/features/documents/documents-client'
import { enginePictures } from '@/features/documents/picture-loader'
import type { Stroke } from '@/features/painting/stroke'
import { paintedStroke } from '@/features/painting/stroke-digest'
import type {
  PlanInputQuery,
  PlanInputs,
} from '@/features/pipeline/plan/plan-inputs'

const DRAWING = 'drawing'
const ALL_KEY = [DRAWING] as const
const PARTS_KEY = [DRAWING, 'part'] as const

type PartKind = PlanInputQuery['kind']

/** What the server answers for each kind of part: null for what is gone or is not the person's. */
type PartAnswers = {
  image: PlanInputs['images'][string]
  document: PlanInputs['documents'][string]
  workflow: PlanInputs['workflows'][string]
  painting: PlanInputs['paintings'][string]
  'ai-result': boolean
  depth: boolean
  lut: PlanInputs['luts'][string]
}

const CHANGEABLE: ReadonlyArray<PartKind> = [
  'image',
  'document',
  'workflow',
  'ai-result',
  'lut',
]

function ignore(): void {}

function partKey(kind: PartKind, id: string) {
  return [...PARTS_KEY, kind, id] as const
}

function wholeKey(documentId: string) {
  return [DRAWING, 'whole', documentId] as const
}

/** Which paintings were read or painted for a document or workflow, by their newest strokes, so they go when it does. */
function paintingsKey(ownerId: string) {
  return [DRAWING, 'paintings-of', ownerId] as const
}

function idOf(query: PlanInputQuery): string {
  switch (query.kind) {
    case 'painting':
      return query.head
    case 'ai-result':
      return query.key
    case 'depth':
      return query.digest
    default:
      return query.id
  }
}

/**
 * How long what the canvas draws from is kept (decision 10 of the server
 * data to-do): for as long as the tab is open, since it is read without a
 * component subscribed to it. A painting never changes under its newest
 * stroke, so one that is held is never asked for again.
 */
export function setDrawingDefaults(client: QueryClient): void {
  const kept = {
    gcTime: Infinity,
    structuralSharing: false,
    networkMode: 'always',
  } as const
  client.setQueryDefaults(ALL_KEY, kept)
  client.setQueryDefaults([...PARTS_KEY, 'painting'], {
    ...kept,
    staleTime: ({ state }) => (state.data === null ? Infinity : 'static'),
  })
}

function keepPart(
  client: QueryClient,
  kind: PartKind,
  answers: Readonly<Record<string, unknown>>,
): void {
  for (const [id, answer] of Object.entries(answers)) {
    client.setQueryData(partKey(kind, id), answer)
  }
}

function keepAnswers(client: QueryClient, inputs: PlanInputs): void {
  keepPart(client, 'image', inputs.images)
  keepPart(client, 'document', inputs.documents)
  keepPart(client, 'workflow', inputs.workflows)
  keepPart(client, 'painting', inputs.paintings)
  keepPart(client, 'ai-result', inputs.aiResults)
  keepPart(client, 'depth', inputs.depths)
  keepPart(client, 'lut', inputs.luts)
}

/** Remembers that the paintings that end with `heads` are drawn in the document or workflow. */
function notePaintings(
  client: QueryClient,
  ownerId: string,
  heads: ReadonlyArray<string>,
): void {
  client.setQueryData<ReadonlySet<string>>(paintingsKey(ownerId), (known) => {
    const added = heads.filter((head) => known?.has(head) !== true)
    return known !== undefined && added.length === 0
      ? known
      : new Set([...(known ?? []), ...added])
  })
}

/** Everything drawing the document reads, in one request, each part kept as if it had been asked for by itself. Drawing goes on without it, asking for one part at a time, so it is not tried twice. */
export function drawingQuery(client: QueryClient, documentId: string) {
  return queryOptions({
    queryKey: wholeKey(documentId),
    queryFn: async () => {
      const inputs = await getDrawing(documentId)
      enginePictures.tryFailedAgain()
      keepAnswers(client, inputs)
      notePaintings(client, documentId, Object.keys(inputs.paintings))
      return true
    },
    staleTime: 0,
    retry: false,
  })
}

function answerIn(
  inputs: PlanInputs,
  query: PlanInputQuery,
): PartAnswers[PartKind] | undefined {
  switch (query.kind) {
    case 'image':
      return inputs.images[query.id]
    case 'document':
      return inputs.documents[query.id]
    case 'workflow':
      return inputs.workflows[query.id]
    case 'painting':
      return inputs.paintings[query.head]
    case 'ai-result':
      return inputs.aiResults[query.key]
    case 'depth':
      return inputs.depths[query.digest]
    case 'lut':
      return inputs.luts[query.id]
  }
}

/** The painting that ends with `head`, from a held one painted on since: each stroke's digest names the painting up to it, so the strokes up to one are the painting it was the newest of. */
function heldWithin(
  client: QueryClient,
  head: string,
): PartAnswers['painting'] | undefined {
  const paintings = client.getQueriesData<PartAnswers['painting']>({
    queryKey: [...PARTS_KEY, 'painting'],
  })
  for (const [, painting] of paintings) {
    const newest = painting?.findIndex(({ stroke }) => stroke.id === head) ?? -1
    if (newest !== -1) return painting?.slice(0, newest + 1)
  }
  return undefined
}

function partQuery(query: PlanInputQuery) {
  return queryOptions({
    queryKey: partKey(query.kind, idOf(query)),
    queryFn: async ({ client }) => {
      if (query.kind === 'painting') {
        const held = heldWithin(client, query.head)
        if (held !== undefined) return held
      }
      const answer = answerIn(await getDrawingPart(query), query)
      if (answer === undefined) {
        throw new Error(
          `The server did not answer for ${query.kind} ${idOf(query)}.`,
        )
      }
      return answer
    },
  })
}

/** Waits for a read of the query that is going on, however it ends. */
async function readGoingOn(
  client: QueryClient,
  queryKey: ReadonlyArray<string>,
): Promise<void> {
  const query = client.getQueryCache().find({ queryKey, exact: true })
  if (query?.state.fetchStatus !== 'idle') await query?.promise?.catch(ignore)
}

/** One thing drawing needs, asked of the server only when it is not known or has changed. Plans that need it at once share one request, and a stroke still being added is waited for. */
export async function readDrawingPart<Kind extends PartKind>(
  client: QueryClient,
  query: Extract<PlanInputQuery, { kind: Kind }>,
): Promise<PartAnswers[Kind]> {
  if (query.kind === 'painting') {
    await readGoingOn(client, partKey(query.kind, idOf(query)))
  }
  const answer = await client.fetchQuery(partQuery(query))
  return answer as PartAnswers[Kind]
}

/** As `readDrawingPart`, for the document or workflow `ownerId`: waits for its whole drawing when that is on its way, and keeps a painting for as long as it is there. */
export async function readPartFor<Kind extends PartKind>(
  client: QueryClient,
  ownerId: string,
  query: Extract<PlanInputQuery, { kind: Kind }>,
): Promise<PartAnswers[Kind]> {
  await readGoingOn(client, wholeKey(ownerId))
  const answer = await readDrawingPart(client, query)
  if (query.kind === 'painting' && answer !== null) {
    notePaintings(client, ownerId, [idOf(query)])
  }
  return answer
}

/**
 * Adds a stroke the person paints after the painting whose newest stroke is
 * `parentHead` (none for a layer's first stroke), saved and digested as the
 * server will store it, so the new painting is planned at once. The painting
 * before it stays as it was, for an undo or a refused save. When that one
 * cannot be read nothing is added, and the new one is asked of the server
 * once it is saved.
 */
export async function addStroke(
  client: QueryClient,
  documentId: string,
  parentHead: string | undefined,
  stroke: Stroke,
): Promise<void> {
  notePaintings(client, documentId, [stroke.id])
  await client
    .fetchQuery({
      queryKey: partKey('painting', stroke.id),
      queryFn: async () => {
        const before =
          parentHead === undefined
            ? []
            : await readDrawingPart(client, {
                kind: 'painting',
                head: parentHead,
              })
        if (before === null) {
          throw new Error('The painting under the stroke is gone.')
        }
        return [...before, await paintedStroke(stroke, before.at(-1))]
      },
      retry: false,
    })
    .catch(ignore)
}

function invalidate(queries: ReadonlyArray<Query>): void {
  for (const query of queries) query.invalidate()
}

/** Marks parts out of date, so they are asked for again when a plan needs them. An answer still on its way may have been read before the change, so it is marked again when it comes. */
function partsChanged(
  client: QueryClient,
  isChanged: (kind: unknown, id: unknown) => boolean,
): void {
  const cache = client.getQueryCache()
  const changed = (): Query[] =>
    cache.findAll({
      queryKey: PARTS_KEY,
      predicate: ({ queryKey }) => isChanged(queryKey[2], queryKey[3]),
    })
  for (const query of changed()) {
    query.invalidate()
    if (query.state.fetchStatus === 'idle') continue
    void query.promise?.then(() => query.invalidate(), ignore)
  }
  const opening = cache.findAll({
    queryKey: [DRAWING, 'whole'],
    fetchStatus: 'fetching',
  })
  for (const { promise } of opening) {
    void promise?.then(() => invalidate(changed()), ignore)
  }
}

/** AI results were made or removed. */
export function aiResultsChanged(client: QueryClient): void {
  partsChanged(client, (kind) => kind === 'ai-result')
}

/** A document or workflow that a layer may use changed or went. */
export function drawingItemChanged(client: QueryClient, id: string): void {
  partsChanged(
    client,
    (kind, partId) =>
      (kind === 'document' || kind === 'workflow') && partId === id,
  )
}

/** Images were uploaded or deleted. */
export function imagesDrawnChanged(client: QueryClient): void {
  enginePictures.tryFailedAgain()
  partsChanged(client, (kind) => kind === 'image')
}

/** LUTs were added or deleted. */
export function lutsDrawnChanged(client: QueryClient): void {
  partsChanged(client, (kind) => kind === 'lut')
}

/** Anything may have changed, as after a time with no live updates. */
export function everythingDrawnChanged(client: QueryClient): void {
  enginePictures.tryFailedAgain()
  partsChanged(client, (kind) => CHANGEABLE.some((each) => each === kind))
}

/** Calls `told` each time something drawing reads is marked out of date, so plans made from it are made again; returns how to stop. */
export function onDrawingChanged(
  client: QueryClient,
  told: () => void,
): () => void {
  return client.getQueryCache().subscribe((event) => {
    if (event.type !== 'updated' || event.action.type !== 'invalidate') return
    const [drawing, part] = event.query.queryKey
    if (drawing === DRAWING && part === PARTS_KEY[1]) told()
  })
}

/** Drops the paintings of a document or workflow that is gone. */
export function forgetPaintingsOf(client: QueryClient, ownerId: string): void {
  const heads = client.getQueryData<ReadonlySet<string>>(paintingsKey(ownerId))
  for (const head of heads ?? []) {
    client.removeQueries({ queryKey: partKey('painting', head), exact: true })
  }
  client.removeQueries({ queryKey: paintingsKey(ownerId), exact: true })
  client.removeQueries({ queryKey: wholeKey(ownerId), exact: true })
}
