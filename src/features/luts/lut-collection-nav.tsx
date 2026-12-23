import { useState } from 'react'

import {
  Accordion,
  AccordionContent,
  AccordionItem,
  AccordionTrigger,
} from '@/components/ui/accordion'
import { OWN_LUTS_LABEL } from '@/features/luts/lut-collection'
import type { LutView } from '@/features/luts/luts-queries'
import { OWN_LUTS } from '@/features/luts/standard-catalogue'
import type { LutCategory } from '@/features/luts/standard-catalogue'
import { cn } from '@/lib/utils'

const ROW =
  'flex w-full items-center rounded-md px-2 py-1.5 text-left text-body-md outline-none hover:bg-accent focus-visible:ring-[3px] focus-visible:ring-ring/50'
const CURRENT = 'bg-accent font-medium text-foreground'

interface LutCollectionNavProps {
  categories: ReadonlyArray<LutCategory>
  value: LutView
  onChange: (view: LutView) => void
}

function ViewButton({
  current,
  className,
  onClick,
  children,
}: {
  current: boolean
  className?: string
  onClick: () => void
  children: React.ReactNode
}): React.JSX.Element {
  return (
    <button
      type="button"
      aria-current={current ? true : undefined}
      className={cn(ROW, current && CURRENT, className)}
      onClick={onClick}
    >
      {children}
    </button>
  )
}

/** Chooses which LUTs the page shows: the User's own, or a collection of the standard ones, which opens onto its subcategories. */
export function LutCollectionNav({
  categories,
  value,
  onChange,
}: LutCollectionNavProps): React.JSX.Element {
  const [open, setOpen] = useState(
    value.collection === OWN_LUTS ? '' : value.collection,
  )

  function handleOpen(collection: string): void {
    setOpen(collection)
    if (collection !== '' && collection !== value.collection)
      onChange({ collection })
  }

  return (
    <nav aria-label="LUT collections" className="flex flex-col gap-1">
      <ViewButton
        current={value.collection === OWN_LUTS}
        onClick={() => onChange({ collection: OWN_LUTS })}
      >
        {OWN_LUTS_LABEL}
      </ViewButton>
      <Accordion
        type="single"
        collapsible
        value={open}
        onValueChange={handleOpen}
        className="flex flex-col gap-1"
      >
        {categories.map((category) => (
          <AccordionItem key={category.id} value={category.id}>
            <AccordionTrigger className={cn(ROW)}>
              {category.label}
            </AccordionTrigger>
            <AccordionContent className="flex flex-col gap-0.5 py-1 pl-3">
              <ViewButton
                current={
                  value.collection === category.id &&
                  value.subcategory === undefined
                }
                onClick={() => onChange({ collection: category.id })}
              >
                All
              </ViewButton>
              {category.subcategories.map((subcategory) => (
                <ViewButton
                  key={subcategory.id}
                  current={
                    value.collection === category.id &&
                    value.subcategory === subcategory.id
                  }
                  onClick={() =>
                    onChange({
                      collection: category.id,
                      subcategory: subcategory.id,
                    })
                  }
                >
                  {subcategory.label}
                </ViewButton>
              ))}
            </AccordionContent>
          </AccordionItem>
        ))}
      </Accordion>
    </nav>
  )
}
