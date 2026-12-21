import type { SelectionEdit } from '@/features/painting/selection'

/** What the Select menu asks an amount for. */
export const SELECTION_AMOUNT_OPS = ['feather', 'grow', 'shrink'] as const
export type SelectionAmountOp = (typeof SELECTION_AMOUNT_OPS)[number]

/** The selection whose amount is being asked for: the layer it is on, and what is done to it. */
export interface SelectionAmountRequest {
  documentId: string
  stepId: string
  op: SelectionAmountOp
}

/** The selection Select and Mask refines: the layer it is on. */
export type SelectAndMaskRequest = Omit<SelectionAmountRequest, 'op'>

/** The edit an amount makes: feathered over `amount` pixels, or grown or shrunk by it. */
export function amountEdit(
  op: SelectionAmountOp,
  amount: number,
): SelectionEdit {
  switch (op) {
    case 'feather':
      return { feather: amount }
    case 'grow':
      return { grow: amount }
    case 'shrink':
      return { grow: -amount }
  }
}
