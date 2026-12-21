import { useEffect, useId, useRef } from 'react'
import type { RemixiconComponentType } from '@remixicon/react'

import { Button } from '@/components/ui/button'
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuRadioGroup,
  DropdownMenuRadioItem,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu'

interface LayerToolbarProps {
  /** The tool buttons, in order. */
  children: React.ReactNode
}

/** The strip of layer tools down the right edge of the canvas, beside the sidebar but not part of it. */
export function LayerToolbar({
  children,
}: LayerToolbarProps): React.JSX.Element {
  return (
    <div
      role="toolbar"
      aria-label="Layer tools"
      aria-orientation="vertical"
      className="flex h-full w-12 shrink-0 flex-col items-center gap-1 border-l border-sidebar-border bg-sidebar py-2 text-sidebar-foreground"
    >
      {children}
    </div>
  )
}

/** A line across the toolbar between groups of buttons. */
export function LayerToolbarSeparator(): React.JSX.Element {
  return (
    <hr
      aria-orientation="horizontal"
      className="my-1 h-px w-6 shrink-0 border-0 bg-sidebar-border"
    />
  )
}

const TOOL_BUTTON_CLASS =
  'aria-disabled:cursor-not-allowed aria-disabled:opacity-50 aria-pressed:bg-muted aria-pressed:text-foreground'

interface LayerToolButtonProps {
  id: string
  label: string
  Icon: RemixiconComponentType
  picked: boolean
  /** Why the tool cannot be used now; the button is greyed out and says so. */
  unusableReason: string | undefined
  /** Called with the tool's id when it is clicked and can be used. */
  onPick: (id: string) => void
  /** The key that picks the tool as people read it, shown in its title; undefined when there is none. */
  shortcut?: string
  /** Every key that picks the tool, as `aria-keyshortcuts` writes them. */
  ariaKeyShortcuts?: string
}

/** A tool button's title: its name with its key, or with why it cannot be used. */
function toolTitle(
  label: string,
  unusableReason: string | undefined,
  shortcut: string | undefined,
): string {
  if (unusableReason !== undefined) return `${label}: ${unusableReason}`
  return shortcut === undefined ? label : `${label} (${shortcut})`
}

/** One tool in the layer toolbar: an icon that is pressed while the tool is picked. */
export function LayerToolButton({
  id,
  label,
  Icon,
  picked,
  unusableReason,
  onPick,
  shortcut,
  ariaKeyShortcuts,
}: LayerToolButtonProps): React.JSX.Element {
  const reasonId = useId()
  const unusable = unusableReason !== undefined

  function handleClick(): void {
    if (!unusable) onPick(id)
  }

  return (
    <>
      <Button
        variant="ghost"
        size="icon"
        aria-label={label}
        aria-pressed={picked}
        aria-disabled={unusable ? true : undefined}
        aria-describedby={unusable ? reasonId : undefined}
        aria-keyshortcuts={ariaKeyShortcuts}
        title={toolTitle(label, unusableReason, shortcut)}
        className={TOOL_BUTTON_CLASS}
        onClick={handleClick}
      >
        <Icon aria-hidden="true" className="size-5" />
      </Button>
      {unusable && (
        <span id={reasonId} hidden>
          {unusableReason}
        </span>
      )}
    </>
  )
}

/** One tool of a group, as its button and its menu item show it. */
export interface LayerToolGroupItem {
  id: string
  label: string
  Icon: RemixiconComponentType
  /** Why the tool cannot be used now; undefined when it can. */
  unusableReason: string | undefined
}

/** How long a press on a group's button is held before its menu opens. */
const HOLD_MS = 500

interface LayerToolGroupButtonProps {
  /** The group's name, which names its menu. */
  label: string
  tools: ReadonlyArray<LayerToolGroupItem>
  /** The tool the button shows and a click picks. */
  shown: LayerToolGroupItem
  /** Whether the shown tool is picked. */
  picked: boolean
  open: boolean
  onOpenChange: (open: boolean) => void
  /** Called with the shown tool's id when the button is clicked and the tool can be used. */
  onPick: (id: string) => void
  /** Called with a tool's id when it is picked from the menu. */
  onChoose: (id: string) => void
  /** The key that picks the shown tool as people read it, shown in its title and the menu; undefined when there is none. */
  shortcut?: string
  /** Every key that picks the shown tool, as `aria-keyshortcuts` writes them. */
  ariaKeyShortcuts?: string
  /** The button's size: the toolbar's, or the smaller one of a sidebar row. */
  size?: GroupButtonSize
  /** Which side of the button its menu opens on. */
  menuSide?: 'left' | 'bottom'
}

/** The sizes a group's button comes in, with its icon's. */
const GROUP_BUTTON_SIZES = {
  icon: 'size-5',
  'icon-sm': 'size-4',
} as const

type GroupButtonSize = keyof typeof GROUP_BUTTON_SIZES

/**
 * Tools sharing one button in the layer toolbar: the button shows one of
 * them, with a triangle in its corner, and a click picks it; holding the
 * button, right-clicking it or pressing ArrowDown opens a menu of all of them.
 */
export function LayerToolGroupButton({
  label,
  tools,
  shown,
  picked,
  open,
  onOpenChange,
  onPick,
  onChoose,
  shortcut,
  ariaKeyShortcuts,
  size = 'icon',
  menuSide = 'left',
}: LayerToolGroupButtonProps): React.JSX.Element {
  const reasonId = useId()
  const holding = useRef<number | undefined>(undefined)
  const held = useRef(false)
  const unusable = shown.unusableReason !== undefined
  const { Icon } = shown

  useEffect(() => () => window.clearTimeout(holding.current), [])

  function stopHolding(): void {
    window.clearTimeout(holding.current)
    holding.current = undefined
  }

  function pickShown(): void {
    if (!unusable) onPick(shown.id)
  }

  function handlePointerDown(
    event: React.PointerEvent<HTMLButtonElement>,
  ): void {
    if (event.button !== 0) return
    event.preventDefault()
    held.current = false
    stopHolding()
    holding.current = window.setTimeout(() => {
      held.current = true
      onOpenChange(true)
    }, HOLD_MS)
  }

  function handleClick(event: React.MouseEvent<HTMLButtonElement>): void {
    stopHolding()
    if (held.current) {
      held.current = false
      return
    }
    if (event.detail === 0) return
    pickShown()
  }

  function handleContextMenu(event: React.MouseEvent<HTMLButtonElement>): void {
    event.preventDefault()
    stopHolding()
    onOpenChange(true)
  }

  function handleKeyDown(event: React.KeyboardEvent<HTMLButtonElement>): void {
    if (event.key !== 'Enter' && event.key !== ' ') return
    event.preventDefault()
    pickShown()
  }

  return (
    <DropdownMenu open={open} onOpenChange={onOpenChange}>
      <DropdownMenuTrigger asChild>
        <Button
          variant="ghost"
          size={size}
          aria-label={shown.label}
          aria-pressed={picked}
          aria-disabled={unusable ? true : undefined}
          aria-describedby={unusable ? reasonId : undefined}
          aria-keyshortcuts={ariaKeyShortcuts}
          title={toolTitle(shown.label, shown.unusableReason, shortcut)}
          className={`relative ${TOOL_BUTTON_CLASS}`}
          onPointerDown={handlePointerDown}
          onPointerUp={stopHolding}
          onPointerLeave={stopHolding}
          onClick={handleClick}
          onContextMenu={handleContextMenu}
          onKeyDown={handleKeyDown}
        >
          <Icon aria-hidden="true" className={GROUP_BUTTON_SIZES[size]} />
          <svg
            data-slot="tool-group-corner"
            aria-hidden="true"
            viewBox="0 0 4 4"
            className="absolute right-1 bottom-1 size-1.5 fill-current opacity-70"
          >
            <path d="M4 0V4H0Z" />
          </svg>
        </Button>
      </DropdownMenuTrigger>
      {unusable && (
        <span id={reasonId} hidden>
          {shown.unusableReason}
        </span>
      )}
      <DropdownMenuContent
        side={menuSide}
        align={menuSide === 'left' ? 'start' : 'end'}
        aria-label={label}
        aria-labelledby={undefined}
      >
        <DropdownMenuRadioGroup value={shown.id} onValueChange={onChoose}>
          {tools.map((tool) => (
            <DropdownMenuRadioItem
              key={tool.id}
              value={tool.id}
              disabled={tool.unusableReason !== undefined}
            >
              <tool.Icon aria-hidden="true" className="size-4" />
              {tool.label}
              {shortcut !== undefined && (
                <span
                  aria-hidden="true"
                  className="ml-auto pl-4 text-caption text-muted-foreground"
                >
                  {shortcut}
                </span>
              )}
            </DropdownMenuRadioItem>
          ))}
        </DropdownMenuRadioGroup>
      </DropdownMenuContent>
    </DropdownMenu>
  )
}
