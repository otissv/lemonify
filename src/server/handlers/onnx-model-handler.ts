import { StreamedFile } from '../http/streamed-file.ts'
import type { OnnxModelService } from '../services/onnx-model-service.ts'

type ModelFile = { params: { name: string; file: string } }

export class OnnxModelHandler {
  readonly #models: OnnxModelService

  constructor(models: OnnxModelService) {
    this.#models = models
  }

  async file({ params }: ModelFile): Promise<StreamedFile> {
    return new StreamedFile(
      await this.#models.browserFile(params.name, params.file),
    )
  }
}
