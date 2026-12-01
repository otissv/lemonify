import { PreviewStatus } from '@/features/documents/document-render'
import type {
  EngineFrame,
  ServerPicture,
} from '@/features/documents/document-render'
import { previewImageUrl } from '@/features/documents/image-urls'
import { loadPicture } from '@/features/documents/load-picture'
import type { StepView } from '@/features/overlay/step-view'
import type { PictureSize } from '@/features/pipeline/canvas'
import { BrowserStartKind } from '@/features/pipeline/plan/browser-plan'
import type { BrowserRenderPlan } from '@/features/pipeline/plan/browser-plan'
import {
  StartPictureKind,
  engineRender,
} from '@/features/pipeline/plan/render-request'
import type { LoadedStart } from '@/features/pipeline/plan/render-request'
import type { RenderEngineClient } from '@/features/render-engine/render-engine-client'

const SERVER_PICTURE_FAILED =
  'The server could not make its part of the picture.'

/** Where the engine picture starts, as the browser gets it. */
export const StartSourceKind = {
  /** The plan's blank canvas: nothing to fetch. */
  Canvas: 'canvas',
  /** A picture to fetch. */
  Url: 'url',
} as const

export type StartSource =
  | { kind: typeof StartSourceKind.Canvas }
  | {
      kind: typeof StartSourceKind.Url
      url: string
      /** The name the engine keeps it under, by what it shows. */
      key: string
      /** The size of what it shows, when the browser knows it already; else the response says, or its own size is. */
      size?: PictureSize
    }

/**
 * What the engine picture of a plan starts from: the blank canvas, an AI
 * result's preview copy, or the server's last picture through the step the
 * plan starts after, even one made before the latest change, which stays on
 * screen until the next is made (decision 5). Undefined while the server has
 * no picture through that step.
 */
export function startSourceOf(
  documentId: string,
  plan: BrowserRenderPlan,
  server: ServerPicture | undefined,
): StartSource | undefined {
  const { start } = plan
  switch (start.kind) {
    case BrowserStartKind.Canvas:
      return { kind: StartSourceKind.Canvas }
    case BrowserStartKind.Image:
      return {
        kind: StartSourceKind.Url,
        url: start.path,
        key: `image:${start.path}`,
      }
    case BrowserStartKind.Server: {
      if (server?.throughStepId !== start.throughStepId) return undefined
      const { key, size } = server
      if (key === undefined || size === undefined) return undefined
      return {
        kind: StartSourceKind.Url,
        url: previewImageUrl(documentId, key),
        key: `server:${key}`,
        size,
      }
    }
  }
}

export interface EngineStatus {
  status: PreviewStatus
  error?: string
}

/** Whether the picture is up to date: it is rendering while the server's part is not the one the plan needs (decision 5). */
export function engineStatusOf(
  plan: BrowserRenderPlan,
  server: ServerPicture | undefined,
): EngineStatus {
  const { start } = plan
  if (start.kind !== BrowserStartKind.Server)
    return { status: PreviewStatus.Ready }
  if (server?.status === PreviewStatus.Failed) {
    return {
      status: PreviewStatus.Failed,
      error: server.error ?? SERVER_PICTURE_FAILED,
    }
  }
  const current =
    server?.status === PreviewStatus.Ready &&
    server.throughStepId === start.throughStepId &&
    server.key === start.key
  return { status: current ? PreviewStatus.Ready : PreviewStatus.Rendering }
}

export interface DrawInput {
  plan: BrowserRenderPlan
  view: StepView | undefined
  start: StartSource
}

async function loadStart(
  start: StartSource,
  signal: AbortSignal,
): Promise<LoadedStart | undefined> {
  if (start.kind === StartSourceKind.Canvas)
    return { kind: StartPictureKind.Canvas }
  const loaded = await loadPicture(start.url, signal)
  if (signal.aborted) {
    loaded.bitmap.close()
    return undefined
  }
  return {
    kind: StartPictureKind.Bitmap,
    key: start.key,
    bitmap: loaded.bitmap,
    size: start.size ?? loaded.size,
  }
}

/**
 * Draws a plan with the browser engine (section 4 of the browser preview
 * to-do): fetches what it starts from, has the engine draw it and every
 * browser step after, and takes the picture as a frame to show. Gives
 * undefined, having freed everything it made, when `signal` says the picture
 * is no longer wanted.
 */
export async function drawEnginePicture(
  input: DrawInput,
  client: RenderEngineClient,
  signal: AbortSignal,
): Promise<EngineFrame | undefined> {
  const start = await loadStart(input.start, signal)
  if (start === undefined) return undefined
  let render: ReturnType<typeof engineRender>
  try {
    render = engineRender(input.plan, start)
  } catch (error) {
    if (start.kind === StartPictureKind.Bitmap) start.bitmap.close()
    throw error
  }
  await client.render(render.request)
  if (signal.aborted) return undefined
  const bitmap = await client.frame(render.request.target)
  if (signal.aborted) {
    bitmap.close()
    return undefined
  }
  return {
    key: render.request.target,
    bitmap,
    size: render.size,
    ...(input.view === undefined ? {} : { view: input.view }),
  }
}
