import type { DeletedLuts } from '@/features/luts/deleted-luts'
import type { LutUser } from '@/features/luts/lut-users'
import type {
  ImportedLut,
  LutPage,
  LutSummary,
} from '@/features/luts/lut.schema'
import type { LutCategory } from '@/features/luts/standard-catalogue'

import { StreamedFile } from '../http/streamed-file.ts'
import { receivedUpload } from '../http/upload-guard.ts'
import type { LutService } from '../services/lut-service.ts'
import type { HandlerContext, ItemContext } from './handler-context.ts'

export class LutHandler {
  readonly #luts: LutService

  constructor(luts: LutService) {
    this.#luts = luts
  }

  list({ actor, query }: HandlerContext): Promise<LutPage> {
    return this.#luts.list(actor, query)
  }

  standard({ query }: HandlerContext): Promise<LutPage> {
    return this.#luts.standard(query)
  }

  categories(): LutCategory[] {
    return this.#luts.categories()
  }

  lookUp({ actor, query }: HandlerContext): Promise<LutSummary[]> {
    return this.#luts.lookUp(actor, query)
  }

  import({ actor, headers = {}, body }: HandlerContext): Promise<ImportedLut> {
    return this.#luts.receive(actor, receivedUpload(headers, body))
  }

  delete({ actor, body }: HandlerContext): Promise<DeletedLuts> {
    return this.#luts.delete(actor, body)
  }

  async file({ actor, params, query }: ItemContext): Promise<StreamedFile> {
    const { fileName, isStored, ...file } = await this.#luts.file(
      actor,
      params.id,
      query,
    )
    return new StreamedFile({
      ...file,
      immutable: isStored,
      ...(isStored ? {} : { downloadAs: fileName }),
    })
  }

  usage({ actor, params }: ItemContext): Promise<LutUser[]> {
    return this.#luts.usage(actor, params.id)
  }
}
