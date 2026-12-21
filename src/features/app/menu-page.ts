import { Page } from '@/features/keybindings/actions'

/** What the menu bar acts on, read from the page address: the kind of page and the document or workflow open on it. */
export type MenuPage =
  | { page: Page.Document; documentId: string }
  | { page: Page.Workflow; workflowId: string }
  | { page: Page.Home | Page.Library | Page.Luts }

const DOCUMENT_PATH = /^\/documents\/([^/]+)\/?$/
const WORKFLOW_PATH = /^\/workflows\/([^/]+)\/?$/

export function menuPageOf(pathname: string): MenuPage {
  const document = DOCUMENT_PATH.exec(pathname)?.[1]
  if (document !== undefined)
    return { page: Page.Document, documentId: decodeURIComponent(document) }
  const workflow = WORKFLOW_PATH.exec(pathname)?.[1]
  if (workflow !== undefined)
    return { page: Page.Workflow, workflowId: decodeURIComponent(workflow) }
  if (pathname === '/library') return { page: Page.Library }
  if (pathname === '/luts') return { page: Page.Luts }
  return { page: Page.Home }
}
