import { useCallback, useEffect, useId, useState } from 'react'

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
import { setTextScript, textScript } from '@/features/sources/text-functions'
import { errorMessage } from '@/lib/error-message'
import { useUiStore } from '@/store/ui-store'

const LOAD_FAILED = 'The scripts could not be loaded.'
const SAVE_FAILED = 'The script could not be saved.'

type ScriptState =
  | { state: 'loading' }
  | { state: 'ready'; view: TextScriptView }
  | { state: 'failed'; error: string }

/** The person's script and the scripts they can choose, loaded each time the dialog opens. */
function useTextScript(open: boolean): ScriptState {
  const [script, setScript] = useState<ScriptState>({ state: 'loading' })
  useEffect(() => {
    if (!open) return
    let current = true
    setScript({ state: 'loading' })
    textScript().then(
      (view) => {
        if (current) setScript({ state: 'ready', view })
      },
      (caught: unknown) => {
        if (current)
          setScript({
            state: 'failed',
            error: errorMessage(caught, LOAD_FAILED),
          })
      },
    )
    return () => {
      current = false
    }
  }, [open])
  return script
}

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
  const [saving, setSaving] = useState(false)
  const [problem, setProblem] = useState<string | null>(null)

  const handleSubmit = useCallback(
    async (event: React.FormEvent<HTMLFormElement>): Promise<void> => {
      event.preventDefault()
      setSaving(true)
      try {
        await setTextScript({ data: { script: chosen } })
        onSaved()
      } catch (caught) {
        setProblem(errorMessage(caught, SAVE_FAILED))
      } finally {
        setSaving(false)
      }
    },
    [chosen, onSaved],
  )

  return (
    <form className="flex flex-col gap-4" onSubmit={handleSubmit}>
      <ScriptChoices
        scripts={view.scripts}
        value={chosen}
        onValueChange={setChosen}
      />
      {problem !== null && (
        <p role="alert" className="text-body-sm text-destructive">
          {problem}
        </p>
      )}
      <Button type="submit" className="self-end" disabled={saving}>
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
  const script = useTextScript(open)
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
          {script.state === 'loading' && (
            <p className="text-body-sm text-muted-foreground">
              Loading the scripts…
            </p>
          )}
          {script.state === 'failed' && (
            <p role="alert" className="text-body-sm text-destructive">
              {script.error}
            </p>
          )}
          {script.state === 'ready' && (
            <ScriptForm view={script.view} onSaved={handleSaved} />
          )}
        </div>
      </DialogContent>
    </Dialog>
  )
}
