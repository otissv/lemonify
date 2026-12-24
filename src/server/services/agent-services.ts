import type { ActivityRecorder } from '../domain/activity-recorder.ts'
import type { IdGenerator } from '../domain/clock.ts'
import { AgentDeletionsService } from './agent-deletions-service.ts'
import { AgentEditsService } from './agent-edits-service.ts'
import { AgentGuideService } from './agent-guide-service.ts'
import { AgentPicturesService } from './agent-pictures-service.ts'
import { AgentWorkService } from './agent-work-service.ts'
import type { AiToolService } from './ai-tool-service.ts'
import type { CreateFromService } from './create-from-service.ts'
import type { DocumentService } from './document-service.ts'
import type { JobService } from './job-service.ts'
import type { LutService } from './lut-service.ts'
import type { OnnxMaskService } from './onnx-mask-service.ts'
import type { PortraitFocusService } from './portrait-focus-service.ts'
import type { PreviewCopyService } from './preview-copy-service.ts'
import type { RenderService } from './render-service.ts'
import type { ResultService } from './result-service.ts'
import type { SearchService } from './search-service.ts'
import type { SourceService } from './source-service.ts'
import type { WorkflowService } from './workflow-service.ts'

/** The services the website and the CLI use too, which agents' work goes through. */
export type SharedServices = {
  activity: ActivityRecorder
  aiTools: AiToolService
  createFrom: CreateFromService
  documents: DocumentService
  jobs: JobService
  luts: LutService
  masks: Pick<OnnxMaskService, 'queue'>
  portraitFocus: Pick<PortraitFocusService, 'queueDepth'>
  previewCopies: Pick<PreviewCopyService, 'sourceOverview' | 'resultOverview'>
  renders: Pick<
    RenderService,
    | 'requestPreview'
    | 'requestWorkflowPreview'
    | 'requestExport'
    | 'requestAiStep'
    | 'fetch'
    | 'fetchWorkflow'
  >
  results: ResultService
  search: SearchService
  sources: SourceService
  workflows: WorkflowService
}

export type AgentServices = SharedServices & {
  deletions: AgentDeletionsService
  edits: AgentEditsService
  guide: AgentGuideService
  pictures: AgentPicturesService
  work: AgentWorkService
}

/** How long agents wait; a test waits less. */
export type AgentWaits = {
  lookMs?: number
  workMs?: number
  runCheckMs?: number
}

/** The services that shape work to the size of an agent's task, over the shared ones. */
export function agentServices(
  shared: SharedServices,
  ids: IdGenerator,
  { lookMs, workMs, runCheckMs }: AgentWaits = {},
): AgentServices {
  const { documents, jobs, luts, renders, results, sources, workflows } = shared
  return {
    ...shared,
    deletions: new AgentDeletionsService({
      documents,
      workflows,
      images: sources,
      luts,
      results,
      activity: shared.activity,
    }),
    edits: new AgentEditsService({ documents, workflows, ids }),
    guide: new AgentGuideService(),
    pictures: new AgentPicturesService({
      renders,
      jobs,
      copies: shared.previewCopies,
      workflows,
      ...(lookMs === undefined ? {} : { waitMs: lookMs }),
    }),
    work: new AgentWorkService({
      renders,
      documents,
      masks: shared.masks,
      focus: shared.portraitFocus,
      jobs,
      workflows,
      results,
      ...(workMs === undefined ? {} : { waitMs: workMs }),
      ...(runCheckMs === undefined ? {} : { runCheckMs }),
    }),
  }
}
