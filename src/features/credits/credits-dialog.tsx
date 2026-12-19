import { useEffect, useState } from 'react'

import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog'
import { listCredits } from '@/features/credits/credits-functions'
import { STANDARD_LUT_CHANGES } from '@/features/luts/standard-lut'
import type { CreditedModel } from '@/lib/images/model-credit'
import { useUiStore } from '@/store/ui-store'

const LINK =
  'underline underline-offset-2 hover:text-foreground focus-visible:outline-2'

interface CreditsListProps {
  credits: ReadonlyArray<CreditedModel>
}

/** Each work that needs credit: its name linked to where it is published, its authors and its licence linked. */
export function CreditsList({ credits }: CreditsListProps): React.JSX.Element {
  if (credits.length === 0)
    return (
      <p className="text-body-md text-muted-foreground">
        Nothing needs credit.
      </p>
    )
  return (
    <ul className="flex flex-col gap-2">
      {credits.map((model) => (
        <li key={model.name} className="text-body-sm">
          <a
            className={LINK}
            href={model.source}
            target="_blank"
            rel="noreferrer noopener"
          >
            {model.description}
          </a>{' '}
          by {model.author}, licensed under{' '}
          <a
            className={LINK}
            href={model.licenceUrl}
            target="_blank"
            rel="noreferrer noopener"
          >
            {model.licence}
          </a>
        </li>
      ))}
    </ul>
  )
}

type CreditsState = ReadonlyArray<CreditedModel> | 'loading' | 'failed'

/** The credits, loaded the first time the dialog opens. */
function useCredits(open: boolean): CreditsState {
  const [credits, setCredits] = useState<CreditsState>('loading')
  const needed = open && credits === 'loading'
  useEffect(() => {
    if (!needed) return
    let current = true
    listCredits()
      .then((loaded) => {
        if (current) setCredits(loaded)
      })
      .catch(() => {
        if (current) setCredits('failed')
      })
    return () => {
      current = false
    }
  }, [needed])
  return credits
}

/** Help > Credits: the standard LUTs and models whose licence requires credit (AI tools decision 8). */
export function CreditsDialog(): React.JSX.Element {
  const open = useUiStore((state) => state.creditsOpen)
  const setOpen = useUiStore((state) => state.setCreditsOpen)
  const credits = useCredits(open)
  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogContent className="flex max-h-[85vh] flex-col gap-4 sm:max-w-2xl">
        <DialogHeader>
          <DialogTitle>Credits</DialogTitle>
          <DialogDescription>
            These are licensed under CC BY 4.0, which asks for credit. Lemonify
            runs the models unchanged. The standard LUTs are changed:{' '}
            {STANDARD_LUT_CHANGES}
          </DialogDescription>
        </DialogHeader>
        <div className="min-h-0 flex-1 overflow-y-auto pr-1">
          {credits === 'failed' && (
            <p role="alert" className="text-caption text-destructive">
              The credits could not be loaded.
            </p>
          )}
          {Array.isArray(credits) && <CreditsList credits={credits} />}
        </div>
      </DialogContent>
    </Dialog>
  )
}
