import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { useId, useState } from 'react'

import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from '@/components/ui/alert-dialog'
import { Button } from '@/components/ui/button'
import { LUT_NAMES, countText } from '@/features/library/item-count'
import { Fact, UsedBy } from '@/features/library/library-facts'
import { onlyItem } from '@/features/library/list-choice'
import { lutShape } from '@/features/luts/lut-grid'
import { usageOf } from '@/features/library/use-source-usage'
import type { SourceUsage } from '@/features/library/use-source-usage'
import type { DeletedLuts } from '@/features/luts/deleted-luts'
import type { LutSelection } from '@/features/luts/lut-requests'
import {
  deleteLutsOptions,
  lutCategoriesQuery,
  lutUsageQuery,
} from '@/features/luts/luts-queries'
import type { ChosenLuts } from '@/features/luts/use-lut-choice'
import type { LutSummary } from '@/features/luts/lut.schema'
import { errorMessage } from '@/lib/error-message'
import { formatSize } from '@/lib/format-size'

const USAGE_FAILED = 'What uses this LUT could not be found.'
const DELETE_FAILED = 'The LUTs could not be deleted.'
const IN_USE =
  'Remove it from the documents and workflows that use it before deleting it.'

function refusalLines({ refused, refusals }: DeletedLuts): string[] {
  const lines: string[] = []
  for (const { id, name, reason } of refusals) {
    lines.push(`${name ?? id} was not deleted: ${reason}`)
  }
  const more = refused - refusals.length
  if (more > 0)
    lines.push(`${countText(more, LUT_NAMES)} more were not deleted.`)
  return lines
}

/** What a delete asks for; the order they are shown in makes no difference to it. */
function deleteOf({ selection }: ChosenLuts): LutSelection {
  if ('ids' in selection) return selection
  const { sort: _sort, ...all } = selection
  return all
}

/** The category and subcategory a standard LUT is filed under. */
function LutShelfFacts({ lut }: { lut: LutSummary }): React.JSX.Element | null {
  const { data: categories } = useQuery(lutCategoriesQuery)
  const category = categories?.find(({ id }) => id === lut.category)
  if (category === undefined) return null
  const subcategory = category.subcategories.find(
    ({ id }) => id === lut.subcategory,
  )
  return (
    <>
      <Fact term="Category" value={category.label} />
      {subcategory !== undefined && (
        <Fact term="Subcategory" value={subcategory.label} />
      )}
    </>
  )
}

function LutFacts({ lut }: { lut: LutSummary }): React.JSX.Element {
  return (
    <div className="flex min-w-0 flex-col gap-2">
      <h2 className="truncate text-title-md font-medium" title={lut.name}>
        {lut.name}
      </h2>
      {lut.description !== null && (
        <p className="text-body-md">{lut.description}</p>
      )}
      <dl className="flex flex-col gap-1 text-body-md">
        <LutShelfFacts lut={lut} />
        <Fact term="Grid" value={lutShape(lut)} />
        <Fact term="File size" value={formatSize(lut.bytes)} />
      </dl>
      {lut.category !== null && <p className="text-body-md">Standard LUT</p>}
    </div>
  )
}

interface DeleteLutsDialogProps {
  chosen: ChosenLuts
  onOpenChange: (open: boolean) => void
  onConfirm: () => void
}

function DeleteLutsDialog({
  chosen,
  onOpenChange,
  onConfirm,
}: DeleteLutsDialogProps): React.JSX.Element {
  const what = onlyItem(chosen)?.name ?? countText(chosen.count, LUT_NAMES)
  return (
    <AlertDialog open onOpenChange={onOpenChange}>
      <AlertDialogContent>
        <AlertDialogHeader>
          <AlertDialogTitle>Delete {what}?</AlertDialogTitle>
          <AlertDialogDescription>
            This cannot be undone. A LUT that a document or a workflow uses is
            kept.
          </AlertDialogDescription>
        </AlertDialogHeader>
        <AlertDialogFooter>
          <AlertDialogCancel>Cancel</AlertDialogCancel>
          <AlertDialogAction onClick={onConfirm}>Delete</AlertDialogAction>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  )
}

interface LutDeleteProps {
  chosen: ChosenLuts
  blocked: boolean
  onDelete: () => void
}

/** Deletes the selected LUTs after asking. */
function LutDelete({
  chosen,
  blocked,
  onDelete,
}: LutDeleteProps): React.JSX.Element {
  const [asking, setAsking] = useState(false)
  const reasonId = useId()

  function handleAsk(): void {
    setAsking(true)
  }

  function handleConfirm(): void {
    setAsking(false)
    onDelete()
  }

  return (
    <>
      <Button
        variant="destructive"
        size="sm"
        disabled={blocked}
        aria-describedby={blocked ? reasonId : undefined}
        onClick={handleAsk}
      >
        Delete
      </Button>
      {blocked && (
        <p id={reasonId} className="text-caption text-muted-foreground">
          {IN_USE}
        </p>
      )}
      {asking && (
        <DeleteLutsDialog
          chosen={chosen}
          onOpenChange={setAsking}
          onConfirm={handleConfirm}
        />
      )}
    </>
  )
}

interface LutDetailsProps {
  chosen: ChosenLuts
}

/** The documents and workflows that use one LUT; none is read without a LUT. */
function useLutUsage(id: string | undefined): SourceUsage | undefined {
  const usage = useQuery({
    ...lutUsageQuery(id ?? ''),
    enabled: id !== undefined,
  })
  return id === undefined ? undefined : usageOf(usage, USAGE_FAILED)
}

function problemsOf(
  deleted: DeletedLuts | undefined,
  error: Error | null,
): string[] {
  if (error !== null) return [errorMessage(error, DELETE_FAILED)]
  return deleted === undefined ? [] : refusalLines(deleted)
}

/** The selected LUTs' details; with one, also what uses it. The delete is kept here, so why some were kept is still said once the others have gone. */
export function LutDetails({ chosen }: LutDetailsProps): React.JSX.Element {
  const single = onlyItem(chosen)
  const usage = useLutUsage(single?.id)
  const remove = useMutation(deleteLutsOptions(useQueryClient()))
  const problems = problemsOf(remove.data, remove.error)
  const blocked = usage?.state === 'ready' && usage.users.length > 0
  const deletable = chosen.items.every(({ category }) => category === null)

  function handleDelete(): void {
    remove.mutate(deleteOf(chosen))
  }

  return (
    <div className="flex min-h-0 flex-1 flex-col gap-4 overflow-y-auto p-4">
      {problems.length > 0 && (
        <div role="alert" className="text-body-md text-destructive">
          {problems.map((problem) => (
            <p key={problem}>{problem}</p>
          ))}
        </div>
      )}
      {chosen.count === 0 ? (
        <p className="text-body-md text-muted-foreground">
          There are no LUTs here.
        </p>
      ) : (
        <>
          {single === undefined ? (
            <h2 className="text-title-md font-medium">
              {countText(chosen.count, LUT_NAMES)} selected
            </h2>
          ) : (
            <LutFacts lut={single} />
          )}
          {usage && <UsedBy usage={usage} subject="LUT" />}
          {deletable && (
            <LutDelete
              chosen={chosen}
              blocked={blocked}
              onDelete={handleDelete}
            />
          )}
        </>
      )}
    </div>
  )
}
