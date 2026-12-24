import type { ActivityService } from '../../../src/server/services/activity-service.ts'
import type { AiToolService } from '../../../src/server/services/ai-tool-service.ts'
import type { ApiDocumentService } from '../../../src/server/services/api-document-service.ts'
import type { AgentAccessService } from '../../../src/server/services/agent-access-service.ts'
import type { ApiKeyService } from '../../../src/server/services/api-key-service.ts'
import type { WebhookService } from '../../../src/server/services/webhook-service.ts'
import type { AuthService } from '../../../src/server/services/auth-service.ts'
import type { CreditService } from '../../../src/server/services/credit-service.ts'
import type { RealtimeService } from '../../../src/server/services/realtime-service.ts'
import type { WorkflowChange } from '../../../src/features/workflows/workflow-change.ts'
import type { DocumentChange } from '../../../src/features/pipeline/document-change.ts'
import type { DocumentBundleService } from '../../../src/server/services/document-bundle-service.ts'
import type { ChosenImagesService } from '../../../src/server/services/chosen-images-service.ts'
import type { CreateFromService } from '../../../src/server/services/create-from-service.ts'
import type { DocumentService } from '../../../src/server/services/document-service.ts'
import type { LutExportService } from '../../../src/server/services/lut-export-service.ts'
import type { LutService } from '../../../src/server/services/lut-service.ts'
import type { MaskService } from '../../../src/server/services/mask-service.ts'
import type { ColourRangeService } from '../../../src/server/services/colour-range-service.ts'
import type { TransparencyMaskService } from '../../../src/server/services/transparency-mask-service.ts'
import type { OnnxMaskService } from '../../../src/server/services/onnx-mask-service.ts'
import type { ClickSelectService } from '../../../src/server/services/click-select-service.ts'
import type { LayerPictureService } from '../../../src/server/services/layer-picture-service.ts'
import type { ObjectRemovalService } from '../../../src/server/services/object-removal-service.ts'
import type { PortraitFocusService } from '../../../src/server/services/portrait-focus-service.ts'
import type { BrowserAiSteps } from '../../../src/server/services/browser-ai-steps.ts'
import type { OnnxModelService } from '../../../src/server/services/onnx-model-service.ts'
import type { PaintBucketService } from '../../../src/server/services/paint-bucket-service.ts'
import type { IdempotencyService } from '../../../src/server/services/idempotency-service.ts'
import type { KeybindingService } from '../../../src/server/services/keybinding-service.ts'
import type { PreviewDetail } from '../preview-detail.ts'
import type { PreviewCopyService } from '../../../src/server/services/preview-copy-service.ts'
import type { JobService } from '../../../src/server/services/job-service.ts'
import type { RecipeService } from '../../../src/server/services/recipe-service.ts'
import type { RenderService } from '../../../src/server/services/render-service.ts'
import type { ResultService } from '../../../src/server/services/result-service.ts'
import type { SourceService } from '../../../src/server/services/source-service.ts'
import type { SearchService } from '../../../src/server/services/search-service.ts'
import type { CaptionService } from '../../../src/server/services/caption-service.ts'
import type { TextReadingService } from '../../../src/server/services/text-reading-service.ts'
import type { UserService } from '../../../src/server/services/user-service.ts'
import type { WorkflowService } from '../../../src/server/services/workflow-service.ts'
import type { ImageCommand } from '../cli.ts'
import {
  documentCreateCommand,
  documentDeleteCommand,
  documentExportCommand,
  documentImportCommand,
  documentListCommand,
  documentMoveCommand,
  documentPreviewCommand,
  documentRedoCommand,
  documentRenameCommand,
  documentShowCommand,
  documentUndoCommand,
} from './document.ts'
import {
  documentStepAddCommand,
  documentStepDisableCommand,
  documentStepEnableCommand,
  documentStepMoveCommand,
  documentStepRemoveCommand,
  documentStepGroupCommand,
  documentStepRenameCommand,
  documentStepUngroupCommand,
  documentStepRunCommand,
  documentStepSetCommand,
} from './document-step.ts'
import { documentCanvasCommand } from './document-canvas.ts'
import {
  lutDeleteCommand,
  lutExportCommand,
  lutImportCommand,
  lutCategoriesCommand,
  lutListCommand,
  lutUsageCommand,
} from './lut.ts'
import {
  lutEditCommand,
  lutUndoCommand,
  lutRedoCommand,
  lutStepAddCommand,
  lutStepSetCommand,
  lutStepResetCommand,
  lutStepRemoveCommand,
  lutStepMoveCommand,
  lutStepEnableCommand,
  lutStepDisableCommand,
  lutStepGroupCommand,
  lutStepRenameCommand,
  lutStepUngroupCommand,
} from './lut-recipe.ts'
import { documentStepConvertCommand } from './document-step-convert.ts'
import { documentStepResetCommand } from './document-step-reset.ts'
import {
  documentStepClearPaintingCommand,
  documentStepPaintCommand,
} from './document-step-paint.ts'
import { documentStepPaintMaskCommand } from './document-step-paint-mask.ts'
import { documentStepMaskColourRangeCommand } from './document-step-mask-colour-range.ts'
import {
  documentStepDepthMapCommand,
  documentStepSkySelectionCommand,
  documentStepPersonSelectionCommand,
  documentStepFaceSelectionCommand,
  documentStepRemoveBackgroundCommand,
} from './document-step-onnx-mask.ts'
import { documentStepClickSelectCommand } from './document-step-click-select.ts'
import { documentStepRemoveObjectCommand } from './document-step-remove-object.ts'
import {
  documentStepPortraitFocusAddCommand,
  documentStepPortraitFocusDepthCommand,
  documentStepPortraitFocusSetCommand,
} from './document-step-portrait-focus.ts'
import { documentSelectCommand } from './document-select.ts'
import { documentSampleCommand } from './document-sample.ts'
import { documentStepCoordinatesCommand } from './document-step-coordinates.ts'
import { aiCatalogueCommand, aiToolsCommand } from './ai.ts'
import { activityListCommand } from './activity.ts'
import {
  webhookCreateCommand,
  webhookDeliveriesCommand,
  webhookListCommand,
  webhookRemoveCommand,
  webhookTestCommand,
  webhookTurnOnCommand,
} from './webhook.ts'
import { apiDocumentCommand } from './api.ts'
import {
  agentApproveCommand,
  agentListCommand,
  agentRemoveCommand,
} from './agent.ts'
import {
  apiKeyCancelCommand,
  apiKeyCreateCommand,
  apiKeyListCommand,
} from './api-key.ts'
import { exportCommand, exportFormatsCommand } from './export.ts'
import {
  keysExportCommand,
  keysImportCommand,
  keysListCommand,
  keysResetCommand,
  keysSetCommand,
  keysUnsetCommand,
} from './keys.ts'
import {
  documentCreateEachCommand,
  workflowAddSourcesCommand,
} from './use-images.ts'
import { jobCancelCommand, jobListCommand, jobShowCommand } from './job.ts'
import {
  resultClearUnusedCommand,
  resultDeleteCommand,
  resultListCommand,
  resultSaveCommand,
  resultShowCommand,
} from './result.ts'
import {
  sourceAddCommand,
  sourceDeleteCommand,
  sourceListCommand,
  sourceShowCommand,
  sourceSearchCommand,
  sourceSimilarCommand,
  sourceCaptionCommand,
  sourceTextCommand,
  sourceTextScriptCommand,
  sourceUsageCommand,
} from './source.ts'
import { creditsCommand } from './credits.ts'
import { userListCommand, userShowCommand } from './user.ts'
import {
  workflowCancelCommand,
  workflowCreateCommand,
  workflowDeleteCommand,
  workflowListCommand,
  workflowPreviewCommand,
  workflowRedoCommand,
  workflowRenameCommand,
  workflowResultsCommand,
  workflowRunCommand,
  workflowRunDeleteCommand,
  workflowRunShowCommand,
  workflowRunsCommand,
  workflowShowCommand,
  workflowUndoCommand,
  workflowUpdateCommand,
} from './workflow.ts'

/**
 * The website and the command line have exactly the same features. Both call
 * the same services, so how a feature behaves cannot differ; these tables make
 * sure each feature is also reachable from both. Every public method of every
 * service must be listed, and the compiler rejects a method that is missing.
 * `parity.test.ts` checks that the tables match the services and that every
 * command they name is registered. Add the command in the same change as the
 * feature, never later.
 */

/** How a service method reaches the command line. */
export type Coverage =
  | ReadonlyArray<ImageCommand>
  /** Only about what is on the screen, so the command line has nothing to match. */
  | { screenOnly: string }
  /** Used by other code, not something a person does. */
  | { internal: string }

/**
 * What a preview can be asked to show of a detail (agent painting decision
 * 6). The preview is the command line's way of looking at the canvas, so each
 * option is about looking, which the website does on the canvas itself.
 */
export const PREVIEW_DETAIL_COVERAGE = {
  crop: { screenOnly: 'the website looks at part of the canvas by panning it' },
  scale: { screenOnly: 'the website looks closely by zooming the canvas' },
  grid: {
    screenOnly:
      'coordinates on the canvas are the readout of agent painting decision 7',
  },
} as const satisfies Record<keyof PreviewDetail, Coverage>

/** The command that makes each kind of edit to a document's pipeline. */
export const DOCUMENT_CHANGE_COMMANDS = {
  'add-step': [documentStepAddCommand],
  'remove-step': [documentStepRemoveCommand],
  'move-step': [documentStepMoveCommand],
  'group-steps': [documentStepGroupCommand],
  ungroup: [documentStepUngroupCommand],
  'rename-step': [documentStepRenameCommand],
  'set-canvas': [documentCanvasCommand],
  'set-enabled': [documentStepEnableCommand, documentStepDisableCommand],
  'set-blend': [documentStepSetCommand],
  'set-layer': [documentStepSetCommand],
  'set-fill': [documentStepSetCommand],
  'set-options': [documentStepSetCommand],
  'set-settings': [documentStepSetCommand],
  'set-image': [documentStepSetCommand],
  'set-embedded': [documentStepSetCommand],
  'reset-step': [documentStepResetCommand],
  'restore-step': [documentUndoCommand],
  'convert-step': [documentStepConvertCommand],
  'restore-layer': [documentUndoCommand],
  'add-stroke': [documentStepPaintCommand],
  'add-mask-stroke': [documentStepPaintMaskCommand],
  'clear-painting': [documentStepClearPaintingCommand],
  'set-painting': [documentUndoCommand, documentRedoCommand],
  'set-selection': [documentSelectCommand],
  'set-mask': [documentStepSetCommand],
  'mask-from-selection': [documentStepSetCommand],
  'set-masks': [documentStepSetCommand],
  'set-clipped': [documentStepSetCommand],
  'set-lut': [documentStepSetCommand],
  'set-portrait-focus': [
    documentStepPortraitFocusSetCommand,
    documentStepSetCommand,
  ],
  'set-portrait-depth': [
    documentStepPortraitFocusAddCommand,
    documentStepPortraitFocusDepthCommand,
  ],
} as const satisfies Record<DocumentChange['type'], ReadonlyArray<ImageCommand>>

/** The command that makes each kind of edit to a workflow's pipeline, inputs and Output settings. The ones a document has go through `workflow update`, which writes the whole workflow as one change. */
export const WORKFLOW_CHANGE_COMMANDS = {
  'set-inputs': [workflowUpdateCommand],
  'set-output': [workflowUpdateCommand],
  'set-canvas-size': [workflowUpdateCommand],
  replace: [workflowUpdateCommand],
} as const satisfies Record<
  Exclude<WorkflowChange['type'], DocumentChange['type']>,
  ReadonlyArray<ImageCommand>
>

const BACKGROUND = { internal: 'runs by itself as part of the app' }
const FOR_AGENTS = {
  internal: 'how an agent over MCP looks at a picture; a person opens the file',
}
const LIFECYCLE = { internal: 'called by another service when something ends' }

export const DOCUMENT_COMMANDS = {
  make: [documentCreateCommand],
  create: [documentCreateCommand],
  createBlank: [documentCreateCommand],
  createFromPipeline: [documentImportCommand],
  list: [documentListCommand],
  get: [documentShowCommand, documentStepCoordinatesCommand],
  names: { internal: 'gives a new document a name no other has' },
  update: [documentRenameCommand, documentMoveCommand],
  delete: [documentDeleteCommand],
  change: [documentStepAddCommand, documentStepSetCommand],
  edit: [documentStepAddCommand, documentStepSetCommand],
  undo: [documentUndoCommand],
  undoEdit: [documentUndoCommand],
  redo: [documentRedoCommand],
  redoEdit: [documentRedoCommand],
} as const satisfies Record<keyof DocumentService, Coverage>

export const MASK_COMMANDS = {
  loadedMaskShape: [documentSelectCommand],
  transferredMask: [documentStepSetCommand],
  selectionOutline: {
    screenOnly:
      'draws the edge of a selection on the canvas when it loads a mask only the server can read',
  },
  maskView: {
    screenOnly:
      'tints a mask over the canvas, or shows it alone, while it is edited; nothing is saved',
  },
} as const satisfies Record<keyof MaskService, Coverage>

export const COLOUR_RANGE_COMMANDS = {
  selectionShape: [documentSelectCommand],
  maskPart: [documentStepMaskColourRangeCommand],
} as const satisfies Record<keyof ColourRangeService, Coverage>

export const TRANSPARENCY_MASK_COMMANDS = {
  mask: [documentStepSetCommand],
} as const satisfies Record<keyof TransparencyMaskService, Coverage>

export const ONNX_MASK_COMMANDS = {
  queue: [
    documentStepRemoveBackgroundCommand,
    documentStepDepthMapCommand,
    documentStepSkySelectionCommand,
    documentStepPersonSelectionCommand,
    documentStepFaceSelectionCommand,
  ],
  addMatte: {
    internal:
      "adds a matte or depth the browser worked out (AI tools decisions 7 and 22); the CLI's commands add the server's the same way",
  },
} as const satisfies Record<keyof OnnxMaskService, Coverage>

export const CLICK_SELECT_COMMANDS = {
  queue: [documentStepClickSelectCommand],
  queuePreview: {
    screenOnly:
      "shows on the canvas what the clicks select so far while the person clicks (AI tools decision 13); nothing is saved, and the CLI's command adds the selection in one go",
  },
  addMatte: {
    internal:
      "adds what the browser selected (AI tools decision 7); the CLI's command adds the server's selection the same way",
  },
} as const satisfies Record<keyof ClickSelectService, Coverage>

export const OBJECT_REMOVAL_COMMANDS = {
  queue: [documentStepRemoveObjectCommand],
  addFill: {
    internal:
      "adds what the browser filled (AI tools decision 17); the CLI's command adds the server's fill the same way",
  },
} as const satisfies Record<keyof ObjectRemovalService, Coverage>

export const LAYER_PICTURE_COMMANDS = {
  picture: {
    internal:
      "gives the browser a layer's pixels when the website's Browser switch runs an AI tool there (AI tools decisions 7, 17, 22 and 32); the CLI always runs it on the server (decision 4)",
  },
} as const satisfies Record<keyof LayerPictureService, Coverage>
export const PORTRAIT_FOCUS_COMMANDS = {
  add: [documentStepPortraitFocusAddCommand],
  queueDepth: [
    documentStepPortraitFocusAddCommand,
    documentStepPortraitFocusDepthCommand,
  ],
  pictureBefore: {
    internal:
      "gives the browser the picture before the step when the website's Browser switch works the depth out there (AI tools decision 28); the CLI always works it out on the server (decision 4)",
  },
  saveDepth: {
    internal:
      "saves a depth the browser worked out (AI tools decision 28); the CLI's commands save the server's the same way",
  },
  focusAt: [
    documentStepPortraitFocusAddCommand,
    documentStepPortraitFocusSetCommand,
  ],
  depthPicture: {
    internal:
      "serves a depth kept with a document to the browser's plan, as the server's engine reads it from the same store (AI tools decision 40); the CLI's renders read it there directly",
  },
} as const satisfies Record<keyof PortraitFocusService, Coverage>

export const BROWSER_AI_STEP_COMMANDS = {
  step: {
    internal:
      "tells the website whether its Browser switch works an AI step out there (AI tools decision 38); the CLI's 'document step run' always runs it on the server (decision 4)",
  },
  picture: {
    internal:
      "gives the browser the picture before an AI step when the website's Browser switch works it out there (AI tools decision 38); the CLI's 'document step run' always runs it on the server (decision 4)",
  },
  save: {
    internal:
      "keeps a result the browser worked out (AI tools decision 38); the CLI's 'document step run' keeps the server's the same way",
  },
} as const satisfies Record<keyof BrowserAiSteps, Coverage>

export const ONNX_MODEL_COMMANDS = {
  browserFile: {
    internal:
      "serves the model files the browser runs from the server's checked copies (AI tools decisions 11 and 12); the CLI always runs the server's models (decision 4)",
  },
} as const satisfies Record<keyof OnnxModelService, Coverage>

export const PAINT_BUCKET_COMMANDS = {
  stroke: [documentStepPaintCommand],
  selectArea: [documentSelectCommand],
} as const satisfies Record<keyof PaintBucketService, Coverage>

export const SOURCE_COMMANDS = {
  upload: [sourceAddCommand],
  receive: [sourceAddCommand],
  list: [sourceListCommand],
  held: { internal: 'which images a document file brings are already there' },
  summary: [sourceShowCommand],
  lookUp: {
    screenOnly: "names the images a page shows; 'source show' describes one",
  },
  usage: [sourceUsageCommand],
  delete: [sourceDeleteCommand],
  get: { internal: 'other services look a source up by id' },
  pathOf: { internal: 'the file a source is stored in' },
  open: { screenOnly: 'serves the picture to the page' },
  sweepOrphans: BACKGROUND,
} as const satisfies Record<keyof SourceService, Coverage>

export const LUT_COMMANDS = {
  import: [lutImportCommand],
  receive: [lutImportCommand],
  add: [lutImportCommand, lutExportCommand],
  list: [lutListCommand],
  standard: [lutListCommand],
  categories: [lutCategoriesCommand],
  isShipped: {
    internal: 'whether a LUT a document file brings ships with Lemonify',
  },
  lookUp: {
    screenOnly: "names the LUTs a page shows; 'lut list' lists them by name",
  },
  usage: [lutUsageCommand],
  delete: [lutDeleteCommand],
  file: [lutExportCommand],
  get: { internal: 'other methods look a LUT up by id' },
  load: { internal: 'reads a stored LUT to write it as a file' },
  sweepOrphans: BACKGROUND,
} as const satisfies Record<keyof LutService, Coverage>

export const RECIPE_COMMANDS = {
  get: [lutEditCommand],
  change: [
    lutStepAddCommand,
    lutStepSetCommand,
    lutStepResetCommand,
    lutStepRemoveCommand,
    lutStepMoveCommand,
    lutStepEnableCommand,
    lutStepDisableCommand,
    lutStepGroupCommand,
    lutStepRenameCommand,
    lutStepUngroupCommand,
  ],
  undo: [lutUndoCommand],
  redo: [lutRedoCommand],
} as const satisfies Record<keyof RecipeService, Coverage>

export const LUT_EXPORT_COMMANDS = {
  export: [lutExportCommand],
} as const satisfies Record<keyof LutExportService, Coverage>

export const SEARCH_COMMANDS = {
  search: [sourceSearchCommand],
  similar: [sourceSimilarCommand],
  waiting: [sourceSearchCommand, sourceSimilarCommand],
  chosen: { internal: 'other services look up the images a request chose' },
  request: {
    internal: 'queued by the library when a new image is uploaded',
  },
  queueWaiting: BACKGROUND,
} as const satisfies Record<keyof SearchService, Coverage>

export const CAPTION_COMMANDS = {
  caption: [sourceCaptionCommand],
  write: [sourceCaptionCommand],
  request: {
    internal: 'queued by the library when a new image is uploaded',
  },
  queueWaiting: BACKGROUND,
} as const satisfies Record<keyof CaptionService, Coverage>

export const TEXT_COMMANDS = {
  text: [sourceTextCommand],
  script: [sourceTextScriptCommand],
  setScript: [sourceTextScriptCommand],
  request: {
    internal: 'queued by the library when a new image is uploaded',
  },
  queueWaiting: BACKGROUND,
} as const satisfies Record<keyof TextReadingService, Coverage>

export const RESULT_COMMANDS = {
  list: [resultListCommand],
  get: [resultShowCommand],
  open: [resultSaveCommand],
  delete: [resultDeleteCommand],
  kept: {
    internal: 'every result that fits, for the services that work through them',
  },
  usage: [resultListCommand],
  assertWithinQuota: { internal: 'checked before a result is stored' },
  record: { internal: 'stores what a finished job made' },
  find: { internal: 'looks for a result a job would make again' },
  findPath: { internal: 'the file a result is stored in' },
  onDocumentDeleted: LIFECYCLE,
  sweepOrphans: BACKGROUND,
} as const satisfies Record<keyof ResultService, Coverage>

export const JOB_COMMANDS = {
  list: [jobListCommand],
  get: [jobShowCommand],
  cancel: [jobCancelCommand],
  enqueue: { internal: 'the services queue work; a person does not' },
  build: { internal: 'makes a job from a request' },
  follow: {
    screenOnly:
      'streams a job’s progress to the page; commands wait for the job instead',
  },
  waitFor: {
    internal: 'how a command waits; the website follows jobs instead',
  },
  sweepFinished: BACKGROUND,
  waitUpTo: {
    internal: 'bounds the wait of a web request; a command waits to the end',
  },
} as const satisfies Record<keyof JobService, Coverage>

export const WORKFLOW_COMMANDS = {
  make: [workflowCreateCommand],
  create: [workflowCreateCommand],
  freeName: [workflowCreateCommand],
  suggestName: { screenOnly: 'fills in the name field of the dialogs' },
  list: [workflowListCommand],
  get: [workflowShowCommand],
  change: [workflowUpdateCommand],
  edit: [workflowUpdateCommand],
  update: [workflowRenameCommand],
  undo: [workflowUndoCommand],
  undoEdit: [workflowUndoCommand],
  redo: [workflowRedoCommand],
  redoEdit: [workflowRedoCommand],
  delete: [workflowDeleteCommand],
  run: [workflowRunCommand],
  getRun: [workflowRunShowCommand],
  listRuns: [workflowRunsCommand],
  cancelRun: [workflowCancelCommand],
  deleteRun: [workflowRunDeleteCommand],
  runOutputs: [workflowResultsCommand],
  writeRunArchive: [workflowResultsCommand],
  openRunArchive: [workflowResultsCommand],
  onJobFinished: LIFECYCLE,
  closeEndedRuns: BACKGROUND,
} as const satisfies Record<keyof WorkflowService, Coverage>

export const CHOSEN_IMAGES_COMMANDS = {
  makeDocuments: [documentCreateEachCommand],
  addToWorkflow: [workflowAddSourcesCommand],
  run: [workflowRunCommand],
} as const satisfies Record<keyof ChosenImagesService, Coverage>

export const CREATE_FROM_COMMANDS = {
  makeWorkflow: [workflowCreateCommand],
  workflowFromDocument: [workflowCreateCommand],
  inputLayers: [workflowCreateCommand],
  inputLayerCandidates: [workflowCreateCommand],
  makeDocument: [documentCreateCommand],
  documentFromWorkflow: [documentCreateCommand],
  insertWorkflow: [documentStepAddCommand],
  embedWorkflow: [documentStepAddCommand, documentStepConvertCommand],
  workflowAsEmbedded: [documentStepAddCommand],
  embedLayer: [documentStepConvertCommand],
  layerAsEmbedded: [documentStepConvertCommand],
} as const satisfies Record<keyof CreateFromService, Coverage>

export const RENDER_COMMANDS = {
  requestExport: [exportCommand],
  exportFormats: [exportFormatsCommand],
  requestAiStep: [documentStepRunCommand],
  clearUnusedResults: [resultClearUnusedCommand],
  requestPreview: [documentPreviewCommand, documentSampleCommand],
  requestThumbnails: { screenOnly: 'the small pictures in the step list' },
  requestWorkflowPreview: [workflowPreviewCommand],
  requestWorkflowThumbnails: {
    screenOnly: 'the small pictures under each workflow node',
  },
  fetchWorkflow: { screenOnly: 'serving workflow diagram pictures' },
  fetch: { screenOnly: 'serves a rendered picture to the page' },
  requestPictureTiles: {
    screenOnly: 'the full-size picture the browser engines draw on',
  },
  pictureInfo: {
    screenOnly: 'the full-size picture the browser engines draw on',
  },
  pictureTile: {
    screenOnly: 'the full-size picture the browser engines draw on',
  },
  requestWorkflowPictureTiles: {
    screenOnly: 'the full-size workflow picture the browser engines draw on',
  },
  workflowPictureInfo: {
    screenOnly: 'the full-size workflow picture the browser engines draw on',
  },
  workflowPictureTile: {
    screenOnly: 'the full-size workflow picture the browser engines draw on',
  },
  planInputs: {
    screenOnly: 'what the browser engines plan the canvas from',
  },
  drawingPart: {
    screenOnly: 'what the browser engines plan the canvas from',
  },
  planInput: {
    screenOnly: 'what the browser engines plan the canvas from',
  },
} as const satisfies Record<keyof RenderService, Coverage>

export const PREVIEW_COPY_COMMANDS = {
  request: {
    internal: 'queued by the services when an image or AI result is stored',
  },
  sourceInfo: {
    screenOnly: 'serves the picture the browser engines render from',
  },
  sourceTile: {
    screenOnly: 'serves the picture the browser engines render from',
  },
  resultInfo: {
    screenOnly: 'serves the picture the browser engines render from',
  },
  resultTile: {
    screenOnly: 'serves the picture the browser engines render from',
  },
  sourceOverview: FOR_AGENTS,
  resultOverview: FOR_AGENTS,
} as const satisfies Record<keyof PreviewCopyService, Coverage>

export const BUNDLE_COMMANDS = {
  exportDocument: [documentExportCommand],
  openExport: [documentExportCommand],
  importDocument: [documentImportCommand],
  importUpload: [documentImportCommand],
  importStream: [documentImportCommand],
  fileNameFor: { internal: 'names the file an export is saved as' },
  resolveDestination: { internal: 'works out where the command writes' },
} as const satisfies Record<keyof DocumentBundleService, Coverage>

export const KEYBINDING_COMMANDS = {
  get: [keysListCommand, keysExportCommand],
  save: [keysImportCommand],
  set: [keysSetCommand, keysUnsetCommand],
  reset: [keysResetCommand],
} as const satisfies Record<keyof KeybindingService, Coverage>

export const IDEMPOTENCY_COMMANDS = {
  once: {
    internal:
      'does a request to the API once, however often it is sent; a command is run once',
  },
  sweep: BACKGROUND,
} as const satisfies Record<keyof IdempotencyService, Coverage>

export const USER_COMMANDS = {
  list: [userListCommand],
  me: [userShowCommand],
  resolveActor: { internal: 'how a command picks the user it acts as' },
} as const satisfies Record<keyof UserService, Coverage>

export const AI_TOOL_COMMANDS = {
  list: [aiToolsCommand],
  catalogue: [aiCatalogueCommand],
} as const satisfies Record<keyof AiToolService, Coverage>

export const ACTIVITY_COMMANDS = {
  record: {
    internal:
      'called by the other services when something worth keeping is done',
  },
  list: [activityListCommand],
  sweep: BACKGROUND,
} as const satisfies Record<keyof ActivityService, Coverage>

export const WEBHOOK_COMMANDS = {
  create: [webhookCreateCommand],
  list: [webhookListCommand],
  remove: [webhookRemoveCommand],
  turnOn: [webhookTurnOnCommand],
  test: [webhookTestCommand],
  deliveries: [webhookDeliveriesCommand],
  sweep: BACKGROUND,
} as const satisfies Record<keyof WebhookService, Coverage>

export const API_KEY_COMMANDS = {
  create: [apiKeyCreateCommand],
  list: [apiKeyListCommand],
  cancel: [apiKeyCancelCommand],
  holderOf: {
    internal:
      'how a request to the API says who it is for; a command acts as --user',
  },
} as const satisfies Record<keyof ApiKeyService, Coverage>

export const AGENT_COMMANDS = {
  list: [agentListCommand],
  approve: [agentApproveCommand],
  approvedOnWebsite: {
    internal: 'called by the sign-in system, which kept the approval already',
  },
  remove: [agentRemoveCommand],
  holderOf: {
    internal:
      'how a request from an agent says who it is for; a command acts as --user',
  },
  sweep: BACKGROUND,
} as const satisfies Record<keyof AgentAccessService, Coverage>

export const API_DOCUMENT_COMMANDS = {
  document: [apiDocumentCommand],
} as const satisfies Record<keyof ApiDocumentService, Coverage>

export const AUTH_COMMANDS = {
  options: {
    screenOnly: 'what the sign-in page shows; a command acts as --user',
  },
} as const satisfies Record<keyof AuthService, Coverage>

export const CREDIT_COMMANDS = {
  list: [creditsCommand],
} as const satisfies Record<keyof CreditService, Coverage>

export const REALTIME_COMMANDS = {
  address: { screenOnly: 'where an open tab hears what changed' },
} as const satisfies Record<keyof RealtimeService, Coverage>
