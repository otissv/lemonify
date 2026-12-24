import { useQueryClient } from '@tanstack/react-query'
import { useNavigate, useRouter, getRouteApi } from '@tanstack/react-router'
import { useCallback } from 'react'

import {
  Menubar,
  MenubarContent,
  MenubarLabel,
  MenubarMenu,
  MenubarItem,
  MenubarTrigger,
} from '@/components/ui/menubar'
import { signOut } from '@/features/auth/auth-client'
import { forgetPerson } from '@/features/auth/session-query'
import { ActionMenu } from '@/features/keybindings/action-menu-items'
import type { ActionMenuEntry } from '@/features/keybindings/action-menu-items'
import { Page, toolActionId } from '@/features/keybindings/actions'
import { useActionContext } from '@/features/keybindings/use-action-context'
import type { MenuPage } from '@/features/app/menu-page'
import { LUT_STEP_KIND } from '@/features/luts/lut-step'
import { SidePanelTab, useUiStore } from '@/store/ui-store'

const rootRoute = getRouteApi('__root__')

type Sections = ReadonlyArray<ReadonlyArray<ActionMenuEntry>>

const FILE_SECTIONS: Sections = [
  [
    { actionId: 'file.newDocument', label: 'New document…' },
    {
      actionId: 'file.newWorkflowFromDocument',
      label: 'New workflow from document…',
    },
    {
      actionId: 'file.newDocumentFromWorkflow',
      label: 'New document from workflow…',
    },
    { actionId: 'file.openImage' },
    { actionId: 'file.openLibrary' },
    { actionId: 'file.importDocument', label: 'Import document…' },
  ],
  [
    { actionId: 'file.exportImage' },
    { actionId: 'file.exportDocument', label: 'Export document…' },
  ],
  [{ actionId: 'file.close' }],
]

/** The panels, in alphabetical order. */
const PANEL_SECTION: ReadonlyArray<ActionMenuEntry> = [
  { actionId: 'panel.export', label: 'Export' },
  { actionId: 'panel.options', label: 'Options' },
  { actionId: 'panel.results', label: 'Results' },
  { actionId: 'panel.tools', label: 'Tools' },
]

/** The Select menu (decision 38 of the painting to-do), for the selected pixel layer. */
const SELECT_SECTIONS: Sections = [
  [{ actionId: 'select.all' }, { actionId: 'select.deselect' }],
  [{ actionId: 'select.invert', label: 'Invert' }],
  [
    { actionId: 'select.feather', label: 'Feather…' },
    { actionId: 'select.grow', label: 'Grow…' },
    { actionId: 'select.shrink', label: 'Shrink…' },
  ],
  [
    { actionId: 'select.refine', label: 'Select and Mask…' },
    { actionId: 'select.colourRange', label: 'Color Range…' },
    { actionId: 'select.quickMask', label: 'Quick Mask' },
  ],
]

const HELP_SECTIONS: Sections = [
  [
    { actionId: 'help.shortcuts', label: 'Keyboard shortcuts…' },
    { actionId: 'help.credits', label: 'Credits…' },
  ],
]

interface AppMenuBarProps {
  /** The page shown, and the document or workflow open on it, which the items act on. */
  menu: MenuPage
}

/**
 * The application's menu: opening images, editing, the view and the account.
 * It sits in the bar across the top of every page. Each item does an action through the
 * same code as its key and shows the key the User has for it, and only the
 * actions that apply on the page are offered.
 */
export function AppMenuBar({ menu }: AppMenuBarProps): React.JSX.Element {
  const documentId = menu.page === Page.Document ? menu.documentId : undefined
  const workflowId = menu.page === Page.Workflow ? menu.workflowId : undefined
  const router = useRouter()
  const client = useQueryClient()
  const navigate = useNavigate()
  const { actor } = rootRoute.useRouteContext()
  const context = useActionContext(menu.page, documentId ?? workflowId)
  const showOriginal = useUiStore((state) =>
    documentId === undefined
      ? false
      : (state.showOriginal[documentId] ?? false),
  )
  const sidebarOpen = useUiStore((state) => state.sidebarOpen)
  const setTextScriptOpen = useUiStore((state) => state.setTextScriptOpen)
  const setApiKeysOpen = useUiStore((state) => state.setApiKeysOpen)
  const setAgentsOpen = useUiStore((state) => state.setAgentsOpen)
  const setWebhooksOpen = useUiStore((state) => state.setWebhooksOpen)
  const setActivityOpen = useUiStore((state) => state.setActivityOpen)
  const sidePanelTab = useUiStore((state) =>
    state.workflowSidePanelOpen ? state.workflowSidePanelTab : undefined,
  )

  const handleSignOut = useCallback((): void => {
    void (async () => {
      await signOut()
      forgetPerson(client)
      await router.invalidate()
      await navigate({ to: '/sign-in' })
    })()
  }, [client, router, navigate])

  const handleTextScript = useCallback((): void => {
    setTextScriptOpen(true)
  }, [setTextScriptOpen])

  const handleApiKeys = useCallback((): void => {
    setApiKeysOpen(true)
  }, [setApiKeysOpen])

  const handleAgents = useCallback((): void => {
    setAgentsOpen(true)
  }, [setAgentsOpen])

  const handleWebhooks = useCallback((): void => {
    setWebhooksOpen(true)
  }, [setWebhooksOpen])

  const handleActivity = useCallback((): void => {
    setActivityOpen(true)
  }, [setActivityOpen])

  const editSections: Sections = [
    [{ actionId: 'edit.undo' }, { actionId: 'edit.redo' }],
    [{ actionId: 'select.delete', label: 'Delete selected pixels' }],
    [
      { actionId: 'edit.addPixelLayer' },
      { actionId: 'edit.addDocumentLayer', label: 'Add document layer…' },
      { actionId: 'edit.addWorkflowLayer', label: 'Add workflow layer…' },
      { actionId: 'edit.addMaskLayer' },
      { actionId: 'edit.addGradientLayer' },
      { actionId: 'edit.addColourLayer' },
      { actionId: 'edit.insertImage' },
      { actionId: 'edit.insertWorkflow', label: 'Insert workflow…' },
      { actionId: 'edit.replaceImage' },
    ],
    [{ actionId: 'edit.setCanvas', label: 'Canvas size…' }],
    [{ actionId: 'edit.showOriginal', checked: showOriginal }],
    [
      { actionId: toolActionId('lut', LUT_STEP_KIND) },
      { actionId: 'edit.aiTools', label: 'AI tools…' },
    ],
  ]
  const viewSections: Sections = [
    PANEL_SECTION,
    [
      { actionId: 'view.editor', label: 'Editor' },
      { actionId: 'view.library', label: 'Library' },
      { actionId: 'view.luts', label: 'LUTs' },
      { actionId: 'view.workflow', label: 'Workflow' },
    ],
    [
      {
        actionId: 'view.runPanel',
        label: 'Run panel',
        checked: sidePanelTab === SidePanelTab.Runs,
      },
      { actionId: 'view.sidebar', label: 'Sidebar', checked: sidebarOpen },
      {
        actionId: 'view.stepPreview',
        label: 'Step preview',
        checked: sidePanelTab === SidePanelTab.Preview,
      },
    ],
  ]

  return (
    <div className="flex min-w-0 flex-col">
      <Menubar aria-label="Application">
        <ActionMenu title="File" context={context} sections={FILE_SECTIONS} />
        <ActionMenu title="Edit" context={context} sections={editSections} />
        <ActionMenu
          title="Select"
          context={context}
          sections={SELECT_SECTIONS}
        />
        <ActionMenu title="View" context={context} sections={viewSections} />
        <ActionMenu title="Help" context={context} sections={HELP_SECTIONS} />
        <MenubarMenu>
          <MenubarTrigger>Account</MenubarTrigger>
          <MenubarContent>
            {actor !== null && <MenubarLabel>{actor.name}</MenubarLabel>}
            <MenubarItem onSelect={handleActivity}>Activity…</MenubarItem>
            <MenubarItem onSelect={handleAgents}>Agents…</MenubarItem>
            <MenubarItem onSelect={handleApiKeys}>API keys…</MenubarItem>
            <MenubarItem onSelect={handleWebhooks}>Webhooks…</MenubarItem>
            <MenubarItem onSelect={handleTextScript}>
              Text in pictures…
            </MenubarItem>
            <MenubarItem onSelect={handleSignOut}>Sign out</MenubarItem>
          </MenubarContent>
        </MenubarMenu>
      </Menubar>
    </div>
  )
}
