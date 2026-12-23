import type { SourceSummary } from '@/features/documents/document'

import type { SourceRecord } from '../dao/source-dao.ts'

/** The part of a Source the browser needs; the bytes are fetched by id. */
export function toSourceSummary(source: SourceRecord): SourceSummary {
  return {
    id: source.id,
    fileName: source.fileName,
    mediaType: source.mediaType,
    bytes: source.bytes,
    width: source.width,
    height: source.height,
  }
}
