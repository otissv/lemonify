import { activityContract } from '@/features/activity/activity-contract'
import {
  aiLayerToolsContract,
  aiStepsContract,
  portraitFocusContract,
} from '@/features/ai/ai-layer-tools-contract'
import {
  aiModelsContract,
  aiToolsContract,
} from '@/features/ai/ai-tools-contract'
import { apiDocumentContract } from '@/features/api-docs/api-document-contract'
import { agentsContract } from '@/features/agents/agents-contract'
import { apiKeysContract } from '@/features/api-keys/api-keys-contract'
import { authContract, usersContract } from '@/features/auth/auth-contract'
import { creditsContract } from '@/features/credits/credits-contract'
import {
  documentsContract,
  drawingContract,
} from '@/features/documents/documents-contract'
import { exportFormatsContract } from '@/features/export/export-formats-contract'
import { jobsContract } from '@/features/jobs/jobs-contract'
import { keybindingsContract } from '@/features/keybindings/keybindings-contract'
import { lutsContract } from '@/features/luts/luts-contract'
import {
  previewCopiesContract,
  rendersContract,
  workflowRendersContract,
} from '@/features/render/renders-contract'
import { resultsContract } from '@/features/results/results-contract'
import { layerToolsContract } from '@/features/tools/layer-tools-contract'
import { realtimeContract } from '@/features/realtime/realtime-contract'
import { imagesContract } from '@/features/sources/images-contract'
import { textScriptContract } from '@/features/sources/text-script-contract'
import { webhooksContract } from '@/features/webhooks/webhooks-contract'
import {
  runsContract,
  workflowsContract,
} from '@/features/workflows/workflows-contract'

/** Every endpoint of the API: its address, what it takes and what it answers. The server implements it and the client is typed by it. */
export const apiContract = {
  activity: activityContract,
  aiLayerTools: aiLayerToolsContract,
  aiModels: aiModelsContract,
  aiSteps: aiStepsContract,
  aiTools: aiToolsContract,
  apiDocument: apiDocumentContract,
  agents: agentsContract,
  apiKeys: apiKeysContract,
  auth: authContract,
  credits: creditsContract,
  documents: documentsContract,
  drawing: drawingContract,
  exportFormats: exportFormatsContract,
  images: imagesContract,
  jobs: jobsContract,
  keybindings: keybindingsContract,
  layerTools: layerToolsContract,
  luts: lutsContract,
  portraitFocus: portraitFocusContract,
  previewCopies: previewCopiesContract,
  realtime: realtimeContract,
  renders: rendersContract,
  results: resultsContract,
  runs: runsContract,
  textScript: textScriptContract,
  users: usersContract,
  webhooks: webhooksContract,
  workflowRenders: workflowRendersContract,
  workflows: workflowsContract,
}
