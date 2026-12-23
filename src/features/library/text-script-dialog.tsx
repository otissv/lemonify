import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { useCallback, useId, useState } from 'react'

import { Button } from '@/components/ui/button'
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog'
import { Label } from '@/components/ui/label'
import { RadioGroup, RadioGroupItem } from '@/components/ui/radio-group'
import type {
  TextScriptChoice,
  TextScriptView,
} from '@/features/sources/picture-text'
import {
  saveTextScriptOptions,
  textScriptQuery,
} from '@/features/sources/text-script-queries'
import { errorMessage } from '@/lib/error-message'
import { useUiStore } from '@/store/ui-store'

const LOAD_FAILED = 'The scripts could not be loaded.'
const SAVE_FAILED = 'The script could not be saved.'

interface ScriptChoicesProps {
  scripts: ReadonlyArray<TextScriptChoice>
  value: string
  onValueChange: (script: string) => void
}

/** One choice per script, named with the languages it reads. */
export function ScriptChoices({
  scripts,
  value,
  onValueChange,
}: ScriptChoicesProps): React.JSX.Element {
  const baseId = useId()
  return (
    <RadioGroup aria-label="Script" value={value} onValueChange={onValueChange}>
      {scripts.map((script) => {
        const itemId = `${baseId}-${script.id}`
        return (
          <div key={script.id} className="flex items-start gap-3">
            <RadioGroupItem id={itemId} value={script.id} className="mt-0.5" />
            <Label
              htmlFor={itemId}
              className="flex flex-col items-start gap-0.5"
            >
              <span>{script.name}</span>
              <span className="text-body-sm text-muted-foreground font-normal">
                {script.languages}
              </span>
            </Label>
          </div>
        )
      })}
    </RadioGroup>
  )
}

interface ScriptFormProps {
  view: TextScriptView
  onSaved: () => void
}

/** The choice of script, saved with the button. */
export function ScriptForm({
  view,
  onSaved,
}: ScriptFormProps): React.JSX.Element {
  const [chosen, setChosen] = useState(view.script)
  const save = useMutation(saveTextScriptOptions(useQueryClient()))
  const { mutate } = save

  const handleSubmit = useCallback(
    (event: React.FormEvent<HTMLFormElement>): void => {
      event.preventDefault()
      mutate(chosen, { onSuccess: onSaved })
    },
    [chosen, mutate, onSaved],
  )

  return (
    <form className="flex flex-col gap-4" onSubmit={handleSubmit}>
      <ScriptChoices
        scripts={view.scripts}
        value={chosen}
        onValueChange={setChosen}
      />
      {save.isError && (
        <p role="alert" className="text-body-sm text-destructive">
          {errorMessage(save.error, SAVE_FAILED)}
        </p>
      )}
      <Button type="submit" className="self-end" disabled={save.isPending}>
        Save
      </Button>
    </form>
  )
}

/**
 * Account > Text in pictures (AI tools decision 93): the script the text in
 * the person's images is read in. Choosing another has their library read
 * again in the background; the old text stays searchable until then.
 */
export function TextScriptDialog(): React.JSX.Element {
  const open = useUiStore((state) => state.textScriptOpen)
  const setOpen = useUiStore((state) => state.setTextScriptOpen)
  const script = useQuery({ ...textScriptQuery, enabled: open })
  const handleSaved = useCallback((): void => {
    setOpen(false)
  }, [setOpen])

  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogContent className="flex max-h-[85vh] flex-col gap-4 sm:max-w-md">
        <DialogHeader>
          <DialogTitle>Text in pictures</DialogTitle>
          <DialogDescription>
            The script the text in your images is read in. Choosing another
            reads all your images again in the background; until then, their old
            text is still found by search.
          </DialogDescription>
        </DialogHeader>
        <div className="min-h-0 flex-1 overflow-y-auto pr-1">
          {script.isPending && (
            <p className="text-body-sm text-muted-foreground">
              Loading the scripts…
            </p>
          )}
          {script.isError && (
            <p role="alert" className="text-body-sm text-destructive">
              {errorMessage(script.error, LOAD_FAILED)}
            </p>
          )}
          {script.data !== undefined && (
            <ScriptForm view={script.data} onSaved={handleSaved} />
          )}
        </div>
      </DialogContent>
    </Dialog>
  )
}
