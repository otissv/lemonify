import { writeFile } from 'node:fs/promises'

import type { UsedSources } from '@/features/pipeline/plan/used-picture'
import type { UsedSnapshot } from '@/features/workflows/used-snapshot'

import type { DocumentDao } from '../dao/document-dao.ts'
import type { SourceDao } from '../dao/source-dao.ts'
import type { WorkflowDao } from '../dao/workflow-dao.ts'
import type { PaintStroke } from '../tools/paint-renderer.ts'
import type { SourceStore } from '../tools/source-store.ts'
import { RenderKind } from '../tools/render-store.ts'
import type { RenderStore } from '../tools/render-store.ts'
import type {
  PlanLutFile,
  PlanSource,
} from '@/features/pipeline/plan/plan-pipeline'
import { canUseLut } from '../dao/lut-dao.ts'
import type { LutDao } from '../dao/lut-dao.ts'

/** Where the User's own items and images are read from as they are now. */
export type OwnedItems = {
  documents: DocumentDao
  workflows: WorkflowDao
  sources: SourceDao
  sourceStore: SourceStore
  luts: LutDao
  lutStore: SourceStore
  /** Where Portrait focus depths are written for the engine to read. */
  renders: DepthFileStore
}

/** A stored image of the owner as planning needs it, or undefined when it is gone or someone else's. */
export function ownedImage(
  ownerId: string,
  items: Pick<OwnedItems, 'sources' | 'sourceStore'>,
): (sourceId: string) => Promise<PlanSource | undefined> {
  return async (sourceId) => {
    const source = await items.sources.findById(sourceId)
    if (source === null || source.ownerId !== ownerId) return undefined
    return {
      contentHash: source.contentHash,
      path: await items.sourceStore.pathOf(source.contentHash),
      width: source.width,
      height: source.height,
    }
  }
}

/** One of the owner's library LUTs, or a standard one, as planning needs it, or undefined when it is gone or someone else's. */
export function ownedLut(
  ownerId: string,
  items: Pick<OwnedItems, 'luts' | 'lutStore'>,
): (lutId: string) => Promise<PlanLutFile | undefined> {
  return async (lutId) => {
    const lut = await items.luts.findById(lutId)
    if (!canUseLut(lut, ownerId)) return undefined
    return {
      contentHash: lut.contentHash,
      path: await items.lutStore.pathOf(lut.contentHash),
    }
  }
}

/** The strokes of one of the owner's paintings, first to last, found by its newest stroke in whichever of their documents keeps it; undefined when none does. */
export function ownedPainting(
  ownerId: string,
  documents: Pick<DocumentDao, 'ownedStrokeChain'>,
): (head: string) => Promise<ReadonlyArray<PaintStroke> | undefined> {
  return async (head) => {
    const chain = await documents.ownedStrokeChain(ownerId, head)
    if (chain.length === 0) return undefined
    const strokes: PaintStroke[] = []
    for (const { stroke, digest } of chain) strokes.push({ stroke, digest })
    return strokes
  }
}

/** Where depths are written for the engine to read. */
export type DepthFileStore = Pick<
  RenderStore,
  'find' | 'reserve' | 'commit' | 'discard'
>

/**
 * Where the engine reads one of the owner's Portrait focus depths (AI tools
 * decision 40): the depth is kept in its document's store and written to a
 * file named by its digest the first time a render needs it. Undefined when
 * none of the owner's documents keeps it.
 */
export function ownedDepthFile(
  ownerId: string,
  items: {
    documents: Pick<DocumentDao, 'ownsDepth' | 'ownedDepth'>
    renders: DepthFileStore
  },
): (digest: string) => Promise<string | undefined> {
  return async (digest) => {
    const { documents, renders } = items
    if (!(await documents.ownsDepth(ownerId, digest))) return undefined
    const kept = await renders.find(RenderKind.PortraitDepth, digest)
    if (kept !== undefined) return kept
    const png = await documents.ownedDepth(ownerId, digest)
    if (png === null) return undefined
    const target = await renders.reserve(RenderKind.PortraitDepth, digest)
    try {
      await writeFile(target.partial, png)
      return await renders.commit(target)
    } catch (error) {
      await renders.discard(target)
      throw error
    }
  }
}

/** The owner's documents, workflows and images as they are now; another User's are never found. */
export function ownedUsedSources(
  ownerId: string,
  items: OwnedItems,
): UsedSources {
  return {
    async document(documentId) {
      const found = await items.documents.findById(documentId)
      return found === null || found.ownerId !== ownerId
        ? undefined
        : found.pipeline
    },
    async workflow(workflowId) {
      const found = await items.workflows.findById(workflowId)
      return found === null || found.ownerId !== ownerId
        ? undefined
        : found.definition
    },
    image: ownedImage(ownerId, items),
  }
}

/** A run's copy of the items its layers use, with the owner's images. */
export function snapshotSources(
  snapshot: UsedSnapshot,
  image: UsedSources['image'],
): UsedSources {
  return {
    document: async (documentId) => snapshot.documents[documentId],
    workflow: async (workflowId) => snapshot.workflows[workflowId],
    image,
  }
}
