import type { AgentTool } from './agent-tool.ts'
import { DOCUMENT_TOOLS } from './tools/document-tools.ts'
import { EDIT_TOOLS } from './tools/edit-tools.ts'
import { LIBRARY_TOOLS } from './tools/library-tools.ts'
import { WORKFLOW_TOOLS } from './tools/workflow-tools.ts'

/** Everything an agent can do for its person over MCP. Each is the size of a task, not of an endpoint (decision 18 of the API design). */
export const AGENT_TOOLS: ReadonlyArray<AgentTool> = [
  ...LIBRARY_TOOLS,
  ...DOCUMENT_TOOLS,
  ...WORKFLOW_TOOLS,
  ...EDIT_TOOLS,
]
