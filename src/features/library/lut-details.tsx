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
import { Fact, UsedBy } from '@/features/library/library-facts'
import { lutShape } from '@/features/library/lut-grid'
import { useUsage } from '@/features/library/use-source-usage'
import { getLutUsage } from '@/features/luts/lut-functions'
import type { LutSummary } from '@/features/luts/lut.schema'
import { errorMessage } from '@/lib/error-message'
import { formatSize } from '@/lib/format-size'
import { useLibraryStore } from '@/store/library-store'
import { useLutStore } from '@/store/lut-store'

const USAGE_FAILED = 'What uses this LUT could not be found.'
const DELETE_FAILED = 'The LUTs could not be deleted.'
const IN_USE =
  'Remove it from the documents and workflows that use it before deleting it.'

function countText(count: number): string {
  return count === 1 ? '1 LUT' : `${count} LUTs`
}

/** The category and subcategory a standard LUT is filed under. */
function LutShelfFacts({ lut }: { lut: LutSummary }): React.JSX.Element | null {
  const category = useLutStore((state) =>
    state.categories.find(({ id }) => id === lut.category),
  )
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
  luts: ReadonlyArray<LutSummary>
  onOpenChange: (open: boolean) => void
  onConfirm: () => void
}

function DeleteLutsDialog({
  luts,
  onOpenChange,
  onConfirm,
}: DeleteLutsDialogProps): React.JSX.Element {
  const [only] = luts
  const what =
    luts.length === 1 && only !== undefined ? only.name : countText(luts.length)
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
  selected: ReadonlyArray<LutSummary>
  blocked: boolean
  onProblems: (problems: ReadonlyArray<string>) => void
}

/** Deletes the selected LUTs after asking, and passes on why each one kept was kept. */
function LutDelete({
  selected,
  blocked,
  onProblems,
}: LutDeleteProps): React.JSX.Element {
  const removeMany = useLutStore((state) => state.removeMany)
  const [asking, setAsking] = useState(false)
  const reasonId = useId()

  async function deleteSelected(): Promise<void> {
    setAsking(false)
    onProblems([])
    const ids: string[] = []
    for (const { id } of selected) ids.push(id)
    try {
      const { refused } = await removeMany(ids)
      const reasons: string[] = []
      for (const { reason } of refused) reasons.push(reason)
      onProblems(reasons)
    } catch (caught) {
      onProblems([errorMessage(caught, DELETE_FAILED)])
    }
  }

  return (
    <>
      <Button
        variant="destructive"
        size="sm"
        disabled={blocked}
        aria-describedby={blocked ? reasonId : undefined}
        onClick={() => setAsking(true)}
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
          luts={selected}
          onOpenChange={setAsking}
          onConfirm={() => void deleteSelected()}
        />
      )}
    </>
  )
}

interface LutDetailsProps {
  selected: ReadonlyArray<LutSummary>
  onClearSelection: () => void
}

/** The selected LUTs' details; with one, also what uses it, read again when this page or another tab may have changed it. */
export function LutDetails({
  selected,
  onClearSelection,
}: LutDetailsProps): React.JSX.Element {
  const changed = useLibraryStore((state) => state.usageVersion)
  const single = selected.length === 1 ? selected[0] : undefined
  const usage = useUsage(getLutUsage, USAGE_FAILED, single?.id, changed)
  const [problems, setProblems] = useState<ReadonlyArray<string>>([])
  const blocked = usage?.state === 'ready' && usage.users.length > 0
  const deletable = selected.every(({ category }) => category === null)

  return (
    <div className="flex min-h-0 flex-col gap-4 overflow-y-auto p-4">
      {problems.length > 0 && (
        <div role="alert" className="text-body-md text-destructive">
          {problems.map((problem) => (
            <p key={problem}>{problem}</p>
          ))}
        </div>
      )}
      {selected.length === 0 ? (
        <p className="text-body-md text-muted-foreground">
          Select a LUT to see its details.
        </p>
      ) : (
        <>
          {single === undefined ? (
            <h2 className="text-title-md font-medium">
              {countText(selected.length)} selected
            </h2>
          ) : (
            <LutFacts lut={single} />
          )}
          {usage && <UsedBy usage={usage} subject="LUT" />}
          {deletable && (
            <LutDelete
              selected={selected}
              blocked={blocked}
              onProblems={setProblems}
            />
          )}
          <Button variant="ghost" size="sm" onClick={onClearSelection}>
            Clear selection
          </Button>
        </>
      )}
    </div>
  )
}
