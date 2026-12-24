import type { ImageCommand } from '../cli.ts'
import { formatsCommand } from './formats.ts'
import { infoCommand } from './info.ts'
import { modelsCommand } from './models.ts'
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
import { creditsCommand } from './credits.ts'
import { schemaCommand } from './schema.ts'
import { sharpCommand } from './sharp.ts'
import { upscaleCommand } from './upscale.ts'
import { userListCommand, userShowCommand } from './user.ts'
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
  documentStepGroupCommand,
  documentStepRenameCommand,
  documentStepUngroupCommand,
  documentStepEnableCommand,
  documentStepMoveCommand,
  documentStepRemoveCommand,
  documentStepRunCommand,
  documentStepSetCommand,
} from './document-step.ts'
import { documentCanvasCommand } from './document-canvas.ts'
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
import { exportCommand, exportFormatsCommand } from './export.ts'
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
import {
  lutDeleteCommand,
  lutExportCommand,
  lutImportCommand,
  lutListCommand,
  lutCategoriesCommand,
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
import {
  keysExportCommand,
  keysImportCommand,
  keysListCommand,
  keysResetCommand,
  keysSetCommand,
  keysUnsetCommand,
} from './keys.ts'
import { workerCommand } from './worker.ts'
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

/** Every `pnpm images` subcommand, in the order the help lists them. */
export const COMMANDS: readonly ImageCommand[] = [
  sharpCommand,
  infoCommand,
  upscaleCommand,
  modelsCommand,
  creditsCommand,
  formatsCommand,
  schemaCommand,
  userListCommand,
  userShowCommand,
  apiKeyCreateCommand,
  apiKeyListCommand,
  apiKeyCancelCommand,
  webhookCreateCommand,
  webhookListCommand,
  webhookRemoveCommand,
  webhookTurnOnCommand,
  webhookTestCommand,
  webhookDeliveriesCommand,
  activityListCommand,
  agentListCommand,
  agentApproveCommand,
  agentRemoveCommand,
  apiDocumentCommand,
  keysListCommand,
  keysSetCommand,
  keysUnsetCommand,
  keysResetCommand,
  keysExportCommand,
  keysImportCommand,
  sourceAddCommand,
  sourceListCommand,
  sourceShowCommand,
  sourceSearchCommand,
  sourceSimilarCommand,
  sourceCaptionCommand,
  sourceTextCommand,
  sourceTextScriptCommand,
  sourceUsageCommand,
  sourceDeleteCommand,
  lutImportCommand,
  lutListCommand,
  lutCategoriesCommand,
  lutUsageCommand,
  lutDeleteCommand,
  lutExportCommand,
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
  documentCreateCommand,
  documentCreateEachCommand,
  documentListCommand,
  documentShowCommand,
  documentRenameCommand,
  documentMoveCommand,
  documentDeleteCommand,
  documentExportCommand,
  documentPreviewCommand,
  documentImportCommand,
  documentUndoCommand,
  documentRedoCommand,
  documentCanvasCommand,
  documentStepAddCommand,
  documentStepRemoveCommand,
  documentStepMoveCommand,
  documentStepSetCommand,
  documentStepResetCommand,
  documentStepConvertCommand,
  documentStepEnableCommand,
  documentStepDisableCommand,
  documentStepGroupCommand,
  documentStepRenameCommand,
  documentStepUngroupCommand,
  documentStepRunCommand,
  documentStepPaintCommand,
  documentStepPaintMaskCommand,
  documentStepMaskColourRangeCommand,
  documentStepRemoveBackgroundCommand,
  documentStepDepthMapCommand,
  documentStepSkySelectionCommand,
  documentStepPersonSelectionCommand,
  documentStepFaceSelectionCommand,
  documentStepClickSelectCommand,
  documentStepRemoveObjectCommand,
  documentStepPortraitFocusAddCommand,
  documentStepPortraitFocusSetCommand,
  documentStepPortraitFocusDepthCommand,
  documentStepClearPaintingCommand,
  documentSelectCommand,
  documentStepCoordinatesCommand,
  documentSampleCommand,
  aiToolsCommand,
  aiCatalogueCommand,
  exportCommand,
  exportFormatsCommand,
  workflowCreateCommand,
  workflowShowCommand,
  workflowListCommand,
  workflowUpdateCommand,
  workflowAddSourcesCommand,
  workflowRenameCommand,
  workflowUndoCommand,
  workflowRedoCommand,
  workflowDeleteCommand,
  workflowRunCommand,
  workflowPreviewCommand,
  workflowResultsCommand,
  workflowRunsCommand,
  workflowCancelCommand,
  workflowRunDeleteCommand,
  workflowRunShowCommand,
  resultListCommand,
  resultShowCommand,
  resultDeleteCommand,
  resultSaveCommand,
  resultClearUnusedCommand,
  jobListCommand,
  jobShowCommand,
  jobCancelCommand,
  workerCommand,
]
