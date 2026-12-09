import type { RemixiconComponentType } from '@remixicon/react'
import { createContext, useContext, useState } from 'react'

import { Button } from '@/components/ui/button'
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu'

type ReportNotice = (notice: string) => void

const MaskNoticeContext = createContext<ReportNotice | null>(null)

class MaskNoticeContextError extends Error {
  constructor() {
    super('useMaskNotice must be inside a MaskActionBar')
    this.name = 'MaskNoticeContextError'
  }
}

/** Says under the mask's actions why the last one could not be done, or '' when it was. */
export function useMaskNotice(): ReportNotice {
  const report = useContext(MaskNoticeContext)
  if (report === null) throw new MaskNoticeContextError()
  return report
}

/** The mask's actions as a row of icons at the bottom of its options (masks decision 22), with one line under them for why the last could not be done. */
export function MaskActionBar({
  children,
}: {
  children: React.ReactNode
}): React.JSX.Element {
  const [notice, setNotice] = useState('')
  return (
    <MaskNoticeContext value={setNotice}>
      <div className="flex flex-col gap-1 border-t border-border pt-3">
        <div
          role="toolbar"
          aria-label="Mask actions"
          aria-orientation="horizontal"
          className="flex items-center gap-1"
        >
          {children}
        </div>
        <p role="status" className="text-caption text-muted-foreground">
          {notice}
        </p>
      </div>
    </MaskNoticeContext>
  )
}

interface MaskActionIconProps {
  /** Names the action for assistive technology and its tooltip. */
  label: string
  Icon: RemixiconComponentType
}

/** One action of the mask as an icon. */
export function MaskActionButton({
  label,
  Icon,
  onClick,
}: MaskActionIconProps & { onClick: () => void }): React.JSX.Element {
  return (
    <Button
      type="button"
      variant="ghost"
      size="icon-sm"
      aria-label={label}
      title={label}
      onClick={onClick}
    >
      <Icon aria-hidden="true" className="size-4" />
    </Button>
  )
}

/** An action of the mask as an icon that opens a menu of the `DropdownMenuItem`s given as children. */
export function MaskActionMenu({
  label,
  Icon,
  align = 'start',
  children,
}: MaskActionIconProps & {
  align?: 'start' | 'end'
  children: React.ReactNode
}): React.JSX.Element {
  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <Button
          type="button"
          variant="ghost"
          size="icon-sm"
          aria-label={label}
          title={label}
        >
          <Icon aria-hidden="true" className="size-4" />
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align={align}>{children}</DropdownMenuContent>
    </DropdownMenu>
  )
}
