import { transferredMask } from '@/features/masks/mask-functions'
import { applyEdit } from '@/features/pipeline/pipeline-sync'

const NOT_MOVED = 'The mask could not be moved or copied. Try again.'

/** Moves or copies step `fromId`'s mask to step `toId` as one undoable change (masks decision 17), lying where it shows on the canvas now; the core makes the mask. Answers why it could not be made, or '' once it is sent. */
export async function transferMask(
  documentId: string,
  fromId: string,
  toId: string,
  move: boolean,
): Promise<string> {
  try {
    const mask = await transferredMask({ data: { documentId, fromId, toId } })
    await applyEdit(documentId, {
      type: 'set-masks',
      masks: [
        { stepId: toId, mask },
        ...(move ? [{ stepId: fromId, mask: null }] : []),
      ],
    })
    return ''
  } catch (error) {
    return error instanceof Error && error.message !== ''
      ? error.message
      : NOT_MOVED
  }
}
