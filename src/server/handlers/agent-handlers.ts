import type { AgentServices } from '../services/agent-services.ts'
import { AgentAiToolHandler } from './agent-ai-tool-handler.ts'
import { AgentCopyHandler } from './agent-copy-handler.ts'
import { AgentDeletionHandler } from './agent-deletion-handler.ts'
import { AgentDocumentHandler } from './agent-document-handler.ts'
import { AgentEditHandler } from './agent-edit-handler.ts'
import { AgentGuideHandler } from './agent-guide-handler.ts'
import { AgentImageHandler } from './agent-image-handler.ts'
import { AgentLutHandler } from './agent-lut-handler.ts'
import { AgentPictureHandler } from './agent-picture-handler.ts'
import { AgentSearchHandler } from './agent-search-handler.ts'
import { AgentWorkHandler } from './agent-work-handler.ts'
import { AgentWorkflowHandler } from './agent-workflow-handler.ts'

/** The handler of every service the MCP tools reach (decision 18 of the API design). */
export type AgentHandlers = {
  aiTools: AgentAiToolHandler
  copies: AgentCopyHandler
  deletions: AgentDeletionHandler
  documents: AgentDocumentHandler
  edits: AgentEditHandler
  guide: AgentGuideHandler
  images: AgentImageHandler
  luts: AgentLutHandler
  pictures: AgentPictureHandler
  search: AgentSearchHandler
  work: AgentWorkHandler
  workflows: AgentWorkflowHandler
}

export function agentHandlers(services: AgentServices): AgentHandlers {
  return {
    aiTools: new AgentAiToolHandler(services.aiTools),
    copies: new AgentCopyHandler(services.createFrom),
    deletions: new AgentDeletionHandler(services.deletions),
    documents: new AgentDocumentHandler(services.documents),
    edits: new AgentEditHandler(services.edits),
    guide: new AgentGuideHandler(services.guide),
    images: new AgentImageHandler(services.sources),
    luts: new AgentLutHandler(services.luts),
    pictures: new AgentPictureHandler(services.pictures),
    search: new AgentSearchHandler(services.search),
    work: new AgentWorkHandler(services.work),
    workflows: new AgentWorkflowHandler(services.workflows),
  }
}
