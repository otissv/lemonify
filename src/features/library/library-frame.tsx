import type { Page } from '@/features/keybindings/actions'
import { KeyBindings } from '@/features/keybindings/key-bindings'
import { LibraryDropZone } from '@/features/library/library-drop-zone'

interface LibraryFrameProps {
  /** The page's heading. */
  title: string
  /** The kind of page, which decides the actions its keys do. */
  page: Page.Library | Page.Luts
  /** What the drop zone holds, for assistive technology. */
  dropLabel: string
  /** What the drop zone says while files are over it. */
  dropHint: string
  onFiles: (files: ReadonlyArray<File>) => void
  /** The page's floating panel. */
  panel: React.ReactNode
  children: React.ReactNode
}

/** A page of the User's items, as the library and LUTs pages are: the heading, the files dropped on it and its floating panel. */
export function LibraryFrame({
  title,
  page,
  dropLabel,
  dropHint,
  onFiles,
  panel,
  children,
}: LibraryFrameProps): React.JSX.Element {
  return (
    <div className="@container relative flex size-full flex-col">
      <KeyBindings page={page} />
      <LibraryDropZone
        label={dropLabel}
        hint={dropHint}
        onFiles={onFiles}
        className="min-h-0 w-full flex-1 overflow-y-auto"
      >
        <div className="flex flex-col gap-4 px-6 py-8 @min-[32rem]:pr-88">
          <h1 className="text-display-md font-light text-muted-foreground">
            {title}
          </h1>
          {children}
        </div>
      </LibraryDropZone>
      {panel}
    </div>
  )
}
