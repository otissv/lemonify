import type { ActivityHandler } from './activity-handler.ts'
import type { AgentAccessHandler } from './agent-access-handler.ts'
import type { AiToolHandler } from './ai-tool-handler.ts'
import type { ApiDocumentHandler } from './api-document-handler.ts'
import type { ApiKeyHandler } from './api-key-handler.ts'
import type { AuthHandler } from './auth-handler.ts'
import type { BrowserAiStepHandler } from './browser-ai-step-handler.ts'
import type { CaptionHandler } from './caption-handler.ts'
import type { ChosenImagesHandler } from './chosen-images-handler.ts'
import type { ClickSelectHandler } from './click-select-handler.ts'
import type { ColourRangeHandler } from './colour-range-handler.ts'
import type { CreateFromHandler } from './create-from-handler.ts'
import type { CreditHandler } from './credit-handler.ts'
import type { DocumentBundleHandler } from './document-bundle-handler.ts'
import type { DocumentHandler } from './document-handler.ts'
import type { JobHandler } from './job-handler.ts'
import type { KeybindingHandler } from './keybinding-handler.ts'
import type { LayerPictureHandler } from './layer-picture-handler.ts'
import type { LutExportHandler } from './lut-export-handler.ts'
import type { LutHandler } from './lut-handler.ts'
import type { MaskHandler } from './mask-handler.ts'
import type { ObjectRemovalHandler } from './object-removal-handler.ts'
import type { OnnxMaskHandler } from './onnx-mask-handler.ts'
import type { OnnxModelHandler } from './onnx-model-handler.ts'
import type { PaintBucketHandler } from './paint-bucket-handler.ts'
import type { PortraitFocusHandler } from './portrait-focus-handler.ts'
import type { PreviewCopyHandler } from './preview-copy-handler.ts'
import type { RealtimeHandler } from './realtime-handler.ts'
import type { RecipeHandler } from './recipe-handler.ts'
import type { RenderHandler } from './render-handler.ts'
import type { ResultHandler } from './result-handler.ts'
import type { SearchHandler } from './search-handler.ts'
import type { SourceHandler } from './source-handler.ts'
import type { TextReadingHandler } from './text-reading-handler.ts'
import type { TransparencyMaskHandler } from './transparency-mask-handler.ts'
import type { UserHandler } from './user-handler.ts'
import type { WebhookHandler } from './webhook-handler.ts'
import type { WorkflowHandler } from './workflow-handler.ts'

/** The handler of every service the API reaches. */
export type Handlers = {
  activity: ActivityHandler
  agents: AgentAccessHandler
  aiTools: AiToolHandler
  apiDocument: ApiDocumentHandler
  apiKeys: ApiKeyHandler
  auth: AuthHandler
  browserAiSteps: BrowserAiStepHandler
  bundles: DocumentBundleHandler
  captions: CaptionHandler
  chosenImages: ChosenImagesHandler
  clickSelect: ClickSelectHandler
  colourRange: ColourRangeHandler
  createFrom: CreateFromHandler
  credits: CreditHandler
  documents: DocumentHandler
  jobs: JobHandler
  keybindings: KeybindingHandler
  layerPictures: LayerPictureHandler
  lutExports: LutExportHandler
  luts: LutHandler
  masks: MaskHandler
  objectRemoval: ObjectRemovalHandler
  onnxMasks: OnnxMaskHandler
  onnxModels: OnnxModelHandler
  paintBucket: PaintBucketHandler
  portraitFocus: PortraitFocusHandler
  previewCopies: PreviewCopyHandler
  realtime: RealtimeHandler
  recipes: RecipeHandler
  renders: RenderHandler
  results: ResultHandler
  search: SearchHandler
  sources: SourceHandler
  texts: TextReadingHandler
  transparencyMasks: TransparencyMaskHandler
  users: UserHandler
  webhooks: WebhookHandler
  workflows: WorkflowHandler
}
