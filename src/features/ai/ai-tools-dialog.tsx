import { useCallback, useId } from 'react'

import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog'
import { Label } from '@/components/ui/label'
import { RadioGroup, RadioGroupItem } from '@/components/ui/radio-group'
import {
  AiRunPlace,
  BROWSER_AI_TOOLS,
  NO_WEBGPU,
  ToolRunChoice,
} from '@/features/ai/ai-run-place'
import { AI_TOOLS } from '@/features/ai/ai-tools'
import type { AiToolId } from '@/features/ai/ai-tools'
import { useWebGpu } from '@/features/ai/use-web-gpu'
import { useUiStore } from '@/store/ui-store'

const PLACE_LABELS: Readonly<Record<AiRunPlace, string>> = {
  [AiRunPlace.Server]: 'Server',
  [AiRunPlace.Browser]: 'Browser',
}

const CHOICE_LABELS: Readonly<Record<ToolRunChoice, string>> = {
  [ToolRunChoice.Global]: 'Use global',
  [ToolRunChoice.Server]: 'Server',
  [ToolRunChoice.Browser]: 'Browser',
}

const PLACES: ReadonlyArray<AiRunPlace> = [
  AiRunPlace.Server,
  AiRunPlace.Browser,
]
const CHOICES: ReadonlyArray<ToolRunChoice> = [
  ToolRunChoice.Global,
  ToolRunChoice.Server,
  ToolRunChoice.Browser,
]

function isPlace(value: string): value is AiRunPlace {
  return PLACES.some((place) => place === value)
}

function isChoice(value: string): value is ToolRunChoice {
  return CHOICES.some((choice) => choice === value)
}

interface PlaceOptionProps {
  place: AiRunPlace
  disabled: boolean
}

function PlaceOption({ place, disabled }: PlaceOptionProps): React.JSX.Element {
  const id = useId()
  return (
    <div className="flex items-center gap-2">
      <RadioGroupItem id={id} value={place} disabled={disabled} />
      <Label htmlFor={id}>{PLACE_LABELS[place]}</Label>
    </div>
  )
}

interface ToolChoiceRowProps {
  tool: AiToolId
  browserBlocked: boolean
}

/** One tool's own switch, which overrides the global one. */
function ToolChoiceRow({
  tool,
  browserBlocked,
}: ToolChoiceRowProps): React.JSX.Element {
  const id = useId()
  const choice = useUiStore(
    (state) => state.aiToolRunChoices[tool] ?? ToolRunChoice.Global,
  )
  const setChoice = useUiStore((state) => state.setToolRunChoice)
  const handleChange = useCallback(
    (event: React.ChangeEvent<HTMLSelectElement>): void => {
      const next = event.target.value
      if (isChoice(next)) setChoice(tool, next)
    },
    [setChoice, tool],
  )
  return (
    <div className="flex items-center justify-between gap-3">
      <Label htmlFor={id}>{AI_TOOLS[tool].label} runs on</Label>
      <select
        id={id}
        value={choice}
        onChange={handleChange}
        className="h-9 rounded-md border border-border bg-transparent px-2 text-body-sm"
      >
        {CHOICES.map((option) => (
          <option
            key={option}
            value={option}
            disabled={option === ToolRunChoice.Browser && browserBlocked}
          >
            {CHOICE_LABELS[option]}
          </option>
        ))}
      </select>
    </div>
  )
}

/**
 * Where the AI tools run (AI tools decision 7): a global switch, Server or
 * Browser, and each tool's own switch over it, kept in this browser. Server
 * is the default, so no model is downloaded to the browser until Browser is
 * chosen; Browser is greyed out, with the reason, where WebGPU is missing.
 * Exports, workflows and the command line always run on the server.
 */
export function AiToolsDialog(): React.JSX.Element {
  const open = useUiStore((state) => state.aiToolsOpen)
  const setOpen = useUiStore((state) => state.setAiToolsOpen)
  const place = useUiStore((state) => state.aiRunPlace)
  const setPlace = useUiStore((state) => state.setAiRunPlace)
  const webGpu = useWebGpu()
  const blocked = webGpu === false
  const labelId = useId()

  const handlePlace = useCallback(
    (next: string): void => {
      if (isPlace(next)) setPlace(next)
    },
    [setPlace],
  )

  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogContent className="flex flex-col gap-4 sm:max-w-md">
        <DialogHeader>
          <DialogTitle>AI tools</DialogTitle>
          <DialogDescription>
            Where the AI tools run in this browser. On Browser, a tool downloads
            its model the first time it runs and keeps it. Exports, workflows
            and the command line always run on the server.
          </DialogDescription>
        </DialogHeader>
        <div className="flex flex-col gap-2">
          <Label id={labelId}>Run AI tools on</Label>
          <RadioGroup
            aria-labelledby={labelId}
            value={place}
            onValueChange={handlePlace}
            className="flex gap-4"
          >
            {PLACES.map((option) => (
              <PlaceOption
                key={option}
                place={option}
                disabled={option === AiRunPlace.Browser && blocked}
              />
            ))}
          </RadioGroup>
          {blocked && (
            <p className="text-caption text-muted-foreground">{NO_WEBGPU}</p>
          )}
        </div>
        <div className="flex flex-col gap-3">
          {BROWSER_AI_TOOLS.map((tool) => (
            <ToolChoiceRow key={tool} tool={tool} browserBlocked={blocked} />
          ))}
        </div>
      </DialogContent>
    </Dialog>
  )
}
