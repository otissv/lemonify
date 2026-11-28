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
import type { SourceSummary } from '@/features/documents/document'
import { imagesText } from '@/features/library/use-library-actions'

interface DeleteImagesDialogProps {
  images: ReadonlyArray<SourceSummary>
  onOpenChange: (open: boolean) => void
  onConfirm: () => void
}

/** Asks before deleting images, which cannot be undone. */
export function DeleteImagesDialog({
  images,
  onOpenChange,
  onConfirm,
}: DeleteImagesDialogProps): React.JSX.Element {
  const [only] = images
  const what =
    images.length === 1 && only !== undefined
      ? only.fileName
      : imagesText(images.length)

  return (
    <AlertDialog open onOpenChange={onOpenChange}>
      <AlertDialogContent>
        <AlertDialogHeader>
          <AlertDialogTitle>Delete {what}?</AlertDialogTitle>
          <AlertDialogDescription>
            This cannot be undone. An image that a document or a workflow uses
            is kept.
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
