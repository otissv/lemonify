import type { PyramidInfo } from '@/lib/images/tile-pyramid'

import { StreamedFile } from '../http/streamed-file.ts'
import type { PreviewCopyService } from '../services/preview-copy-service.ts'
import type { HandlerContext, ItemContext } from './handler-context.ts'

type PreviewCopies = Pick<
  PreviewCopyService,
  'sourceInfo' | 'sourceTile' | 'resultInfo' | 'resultTile'
>
type SourceTile = HandlerContext & { params: { id: string; tile: string } }
type ResultPicture = HandlerContext & { params: { key: string } }
type ResultTile = HandlerContext & { params: { key: string; tile: string } }

export class PreviewCopyHandler {
  readonly #copies: PreviewCopies

  constructor(copies: PreviewCopies) {
    this.#copies = copies
  }

  image({ actor, params, signal }: ItemContext): Promise<PyramidInfo> {
    return this.#copies.sourceInfo(actor, params.id, signal)
  }

  async imageTile({
    actor,
    params,
    signal,
  }: SourceTile): Promise<StreamedFile> {
    const { id, tile } = params
    const made = await this.#copies.sourceTile(actor, id, tile, signal)
    return StreamedFile.ofPicture(made.data, made.mediaType)
  }

  result({ actor, params, signal }: ResultPicture): Promise<PyramidInfo> {
    return this.#copies.resultInfo(actor, params.key, signal)
  }

  async resultTile({
    actor,
    params,
    signal,
  }: ResultTile): Promise<StreamedFile> {
    const { key, tile } = params
    const made = await this.#copies.resultTile(actor, key, tile, signal)
    return StreamedFile.ofPicture(made.data, made.mediaType)
  }
}
