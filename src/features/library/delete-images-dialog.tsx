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
import { onlyImage } from '@/features/library/chosen-images'
import type { ChosenImages } from '@/features/library/chosen-images'
import { imagesText } from '@/features/library/image-count'

interface DeleteImagesDialogProps {
  chosen: ChosenImages
  onOpenChange: (open: boolean) => void
  onConfirm: () => void
}

/** Asks before deleting images, which cannot be undone. */
export function DeleteImagesDialog({
  chosen,
  onOpenChange,
  onConfirm,
}: DeleteImagesDialogProps): React.JSX.Element {
  const what = onlyImage(chosen)?.fileName ?? imagesText(chosen.count)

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
