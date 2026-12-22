import type { PictureModels } from '../ai/picture-models.ts'
import {
  FakeCaptionEngine,
  FakeSearchEngine,
  FakeTextReadingEngine,
} from './fakes.ts'

/** Takes the place of `src/server/ai/picture-models.ts` in the tests, so uploading a picture downloads and runs no model. */
export function createPictureModels(): PictureModels {
  return {
    searchEngine: new FakeSearchEngine(),
    captionEngine: new FakeCaptionEngine(),
    textEngine: new FakeTextReadingEngine(),
  }
}
