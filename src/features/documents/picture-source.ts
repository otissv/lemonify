import type { EngineFrame } from '@/features/documents/document-render'

/** Where a picture on screen comes from. */
export const PictureSourceKind = {
  /** An image the browser loads: a server preview, or the original. */
  Url: 'url',
  /** A frame the browser engine drew (section 4 of the browser preview to-do). */
  Frame: 'frame',
} as const

export type PictureSource =
  | { kind: typeof PictureSourceKind.Url; url: string }
  | { kind: typeof PictureSourceKind.Frame; frame: EngineFrame }

/** Names the picture a source shows: the same name is the same picture. */
export function pictureSourceId(source: PictureSource): string {
  return source.kind === PictureSourceKind.Url
    ? `url:${source.url}`
    : `frame:${source.frame.key}`
}
