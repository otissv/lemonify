import { getRouteApi } from '@tanstack/react-router'
import { useCallback } from 'react'

import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs'
import { Page } from '@/features/keybindings/actions'
import { KeyBindings } from '@/features/keybindings/key-bindings'
import { LibraryDropZone } from '@/features/library/library-drop-zone'

const libraryRoute = getRouteApi('/library')

/** The kinds of item the library holds, one tab each. */
export const LibraryTab = {
  Images: 'images',
  Luts: 'luts',
} as const
export type LibraryTab = (typeof LibraryTab)[keyof typeof LibraryTab]

interface LibraryFrameProps {
  tab: LibraryTab
  /** What the drop zone holds, for assistive technology. */
  dropLabel: string
  /** What the drop zone says while files are over it. */
  dropHint: string
  onFiles: (files: ReadonlyArray<File>) => void
  /** The tab's floating panel. */
  panel: React.ReactNode
  children: React.ReactNode
}

/** The library page around one of its tabs: the heading, the tabs, the files dropped on it and the tab's floating panel. The tab is kept in the page address. */
export function LibraryFrame({
  tab,
  dropLabel,
  dropHint,
  onFiles,
  panel,
  children,
}: LibraryFrameProps): React.JSX.Element {
  const navigate = libraryRoute.useNavigate()
  const handleTabChange = useCallback(
    (next: string) => {
      const search = next === LibraryTab.Luts ? { tab: LibraryTab.Luts } : {}
      void navigate({ search, replace: false })
    },
    [navigate],
  )

  return (
    <div className="@container relative flex size-full flex-col">
      <KeyBindings page={Page.Library} />
      <LibraryDropZone
        label={dropLabel}
        hint={dropHint}
        onFiles={onFiles}
        className="min-h-0 w-full flex-1 overflow-y-auto"
      >
        <div className="flex flex-col gap-6 px-6 py-8 @min-[32rem]:pr-88">
          <h1 className="text-display-md font-light text-muted-foreground">
            Library
          </h1>
          <Tabs value={tab} onValueChange={handleTabChange} className="gap-4">
            <TabsList>
              <TabsTrigger value={LibraryTab.Images}>Images</TabsTrigger>
              <TabsTrigger value={LibraryTab.Luts}>LUTs</TabsTrigger>
            </TabsList>
            <TabsContent value={tab} className="flex flex-col gap-4">
              {children}
            </TabsContent>
          </Tabs>
        </div>
      </LibraryDropZone>
      {panel}
    </div>
  )
}
