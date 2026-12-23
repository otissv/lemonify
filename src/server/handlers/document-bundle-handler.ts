import type { DocumentView } from '@/features/documents/document'

import { StreamedFile } from '../http/streamed-file.ts'
import type { DocumentBundleService } from '../services/document-bundle-service.ts'
import type { HandlerContext, ItemContext } from './handler-context.ts'

type Bundles = Pick<DocumentBundleService, 'openExport' | 'importUpload'>

/** A header that holds a number, or undefined when it is missing or holds something else. */
function numberIn(value: unknown): number | undefined {
  const number = typeof value === 'string' ? Number(value) : Number.NaN
  return Number.isFinite(number) ? number : undefined
}

export class DocumentBundleHandler {
  readonly #bundles: Bundles

  constructor(bundles: Bundles) {
    this.#bundles = bundles
  }

  async file({ actor, params }: ItemContext): Promise<StreamedFile> {
    const { stream, mediaType, bytes, fileName } =
      await this.#bundles.openExport(actor, params.id)
    return new StreamedFile({
      stream,
      mediaType,
      bytes,
      downloadAs: fileName,
      immutable: false,
    })
  }

  import({ actor, headers, body }: HandlerContext): Promise<DocumentView> {
    const bytes = numberIn(headers?.['content-length'])
    const mediaType = headers?.['content-type']
    return this.#bundles.importUpload(actor, { mediaType, body, bytes })
  }
}
