import type { Stroke } from '@/features/painting/stroke'
import { paintedStroke } from '@/features/painting/stroke-digest'
import {
  portraitDepthUrl,
  resultPreviewCopyUrl,
  sourcePreviewCopyUrl,
} from '@/features/documents/image-urls'
import { lutUrl } from '@/features/luts/lut-url'
import type { Pipeline } from '@/features/pipeline/pipeline'
import type {
  PlanImage,
  PlanInputQuery,
  PlanInputs,
} from '@/features/pipeline/plan/plan-inputs'
import type {
  PlanLookups,
  PlanSource,
} from '@/features/pipeline/plan/plan-pipeline'
import type { PaintStroke } from '@/features/pipeline/plan/plan-steps'
import { usedPicture } from '@/features/pipeline/plan/used-picture'
import type { UsedSources } from '@/features/pipeline/plan/used-picture'
import type { WorkflowDefinition } from '@/features/workflows/workflow'

/** Asks the server for one thing planning needs, for the signed-in User. */
export type PlanInputFetcher = (query: PlanInputQuery) => Promise<PlanInputs>

function clear(values: Record<string, unknown>): void {
  for (const id of Object.keys(values)) delete values[id]
}

/** The answer held for `id`, or undefined when there is none yet. */
function heldIn<Value>(
  values: Readonly<Record<string, Value>>,
  id: string,
): Value | undefined {
  return Object.hasOwn(values, id) ? values[id] : undefined
}

function queryKey(query: PlanInputQuery): string {
  switch (query.kind) {
    case 'painting':
      return `painting:${query.head}`
    case 'ai-result':
      return `ai-result:${query.key}`
    case 'depth':
      return `depth:${query.digest}`
    default:
      return `${query.kind}:${query.id}`
  }
}

/**
 * What the browser holds of what planning reads (section 3 of the browser
 * preview to-do): given whole when a document opens, asked for one thing at a
 * time when a plan reaches something new, and forgotten when the live-update
 * channel says it changed. Two plans that need the same thing at once share
 * one request.
 */
export class PlanInputCache {
  readonly #fetch: PlanInputFetcher
  readonly #inputs: PlanInputs = {
    images: {},
    documents: {},
    workflows: {},
    paintings: {},
    aiResults: {},
    depths: {},
    luts: {},
  }
  readonly #asking = new Map<string, Promise<void>>()
  /** Strokes being digested, by the key of the painting they end. */
  readonly #adding = new Map<string, Promise<void>>()
  readonly #listeners = new Set<() => void>()

  constructor(fetch: PlanInputFetcher) {
    this.#fetch = fetch
  }

  /** Keeps every answer in `inputs`, over what it held. */
  add(inputs: PlanInputs): void {
    Object.assign(this.#inputs.images, inputs.images)
    Object.assign(this.#inputs.documents, inputs.documents)
    Object.assign(this.#inputs.workflows, inputs.workflows)
    Object.assign(this.#inputs.paintings, inputs.paintings)
    Object.assign(this.#inputs.aiResults, inputs.aiResults)
    Object.assign(this.#inputs.depths, inputs.depths)
    Object.assign(this.#inputs.luts, inputs.luts)
  }

  /**
   * The answer to `query` once it is held, asking the server for it first
   * when it is not. A stroke still being added is waited for first, and the
   * server asked only when that could not add it.
   */
  async #known<Value>(
    query: PlanInputQuery,
    held: () => Value | undefined,
  ): Promise<Value> {
    const now = held()
    if (now !== undefined) return now
    const key = queryKey(query)
    const adding = this.#adding.get(key)
    if (adding !== undefined) {
      await adding
      const added = held()
      if (added !== undefined) return added
    }
    let asking = this.#asking.get(key)
    if (asking === undefined) {
      asking = this.#fetch(query).then((answer) => this.add(answer))
      this.#asking.set(key, asking)
      void asking.then(
        () => this.#asking.delete(key),
        () => this.#asking.delete(key),
      )
    }
    await asking
    const answer = held()
    if (answer === undefined) {
      throw new Error(`The server did not answer for ${key}.`)
    }
    return answer
  }

  async image(id: string): Promise<PlanImage | undefined> {
    const found = await this.#known({ kind: 'image', id }, () =>
      heldIn(this.#inputs.images, id),
    )
    return found ?? undefined
  }

  async document(id: string): Promise<Pipeline | undefined> {
    const found = await this.#known({ kind: 'document', id }, () =>
      heldIn(this.#inputs.documents, id),
    )
    return found ?? undefined
  }

  async workflow(id: string): Promise<WorkflowDefinition | undefined> {
    const found = await this.#known({ kind: 'workflow', id }, () =>
      heldIn(this.#inputs.workflows, id),
    )
    return found ?? undefined
  }

  async painting(
    head: string,
  ): Promise<ReadonlyArray<PaintStroke> | undefined> {
    const found = await this.#known({ kind: 'painting', head }, () =>
      heldIn(this.#inputs.paintings, head),
    )
    return found ?? undefined
  }

  aiResult(key: string): Promise<boolean> {
    return this.#known({ kind: 'ai-result', key }, () =>
      heldIn(this.#inputs.aiResults, key),
    )
  }

  /** Whether one of the User's documents keeps the Portrait focus depth; a depth never changes under its digest, so the answer is kept. */
  depth(digest: string): Promise<boolean> {
    return this.#known({ kind: 'depth', digest }, () =>
      heldIn(this.#inputs.depths, digest),
    )
  }

  /** A library LUT's content, or undefined when it is gone. */
  async lut(id: string): Promise<{ contentHash: string } | undefined> {
    const found = await this.#known({ kind: 'lut', id }, () =>
      heldIn(this.#inputs.luts, id),
    )
    return found ?? undefined
  }

  /** Calls `listener` whenever something held is forgotten, so plans made from it are made again; returns how to stop. */
  subscribe(listener: () => void): () => void {
    this.#listeners.add(listener)
    return () => {
      this.#listeners.delete(listener)
    }
  }

  #changed(): void {
    for (const listener of this.#listeners) listener()
  }

  /** An AI result was made or removed: whether each key has one is asked again. */
  forgetAiResults(): void {
    clear(this.#inputs.aiResults)
    this.#changed()
  }

  /** A document or workflow a layer uses changed or went: it is read again. */
  forgetItem(id: string): void {
    delete this.#inputs.documents[id]
    delete this.#inputs.workflows[id]
    this.#changed()
  }

  /** An image was uploaded or deleted: whether each image is still there is asked again. */
  forgetImages(): void {
    clear(this.#inputs.images)
    this.#changed()
  }

  /** A LUT was added or deleted: whether each LUT is still there is asked again. */
  forgetLuts(): void {
    clear(this.#inputs.luts)
    this.#changed()
  }

  /** After a time with no live updates, everything that can change is read again; a painting never changes under its newest stroke, so it is kept. */
  forgetChangeable(): void {
    clear(this.#inputs.images)
    clear(this.#inputs.documents)
    clear(this.#inputs.workflows)
    clear(this.#inputs.aiResults)
    clear(this.#inputs.luts)
    this.#changed()
  }

  /**
   * Adds a stroke the person paints after the painting whose newest stroke is
   * `parentHead` (none for a layer's first stroke), saved and digested as the
   * server will store it, so the painting is planned at once.
   */
  addStroke(parentHead: string | undefined, stroke: Stroke): Promise<void> {
    const key = queryKey({ kind: 'painting', head: stroke.id })
    const adding = this.#digest(parentHead, stroke).finally(() => {
      if (this.#adding.get(key) === adding) this.#adding.delete(key)
    })
    this.#adding.set(key, adding)
    return adding
  }

  /** Keeps the painting the stroke ends; when the painting before it cannot be read, keeps nothing, so the painting is asked of the server once it is saved. */
  async #digest(parentHead: string | undefined, stroke: Stroke): Promise<void> {
    try {
      const before =
        parentHead === undefined ? [] : await this.painting(parentHead)
      if (before === undefined) return
      const added = await paintedStroke(stroke, before.at(-1))
      this.#inputs.paintings[stroke.id] = [...before, added]
    } catch {
      // Planning asks the server for this painting instead.
    }
  }
}

/** The lookups the browser plans with: what `cache` holds, with each image read from its preview copy (decision 4 of the browser preview to-do). */
export function browserLookups(cache: PlanInputCache): PlanLookups {
  async function image(id: string): Promise<PlanSource | undefined> {
    const found = await cache.image(id)
    return found === undefined
      ? undefined
      : { ...found, path: sourcePreviewCopyUrl(id) }
  }
  const used: UsedSources = {
    document: (id) => cache.document(id),
    workflow: (id) => cache.workflow(id),
    image,
  }
  return {
    source: image,
    used: (item) => usedPicture(item, used),
    painting: (head) => cache.painting(head),
    async aiResultPath(key) {
      return (await cache.aiResult(key)) ? resultPreviewCopyUrl(key) : undefined
    },
    async depth(digest) {
      return (await cache.depth(digest)) ? portraitDepthUrl(digest) : undefined
    },
    async lut(id) {
      const found = await cache.lut(id)
      return found === undefined ? undefined : { ...found, path: lutUrl(id) }
    },
  }
}
