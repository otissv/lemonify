import type { ExportedLut } from '@/features/luts/lut-export'

import type { LutExportService } from '../services/lut-export-service.ts'
import type { ItemContext } from './handler-context.ts'

type LutExports = Pick<LutExportService, 'export'>

export class LutExportHandler {
  readonly #exports: LutExports

  constructor(exports: LutExports) {
    this.#exports = exports
  }

  document({ actor, params, body }: ItemContext): Promise<ExportedLut> {
    return this.#exports.export(actor, params.id, body)
  }
}
