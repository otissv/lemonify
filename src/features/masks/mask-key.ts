import type { Mask, MaskStep } from '@/features/masks/mask'
import { MaskInputError } from '@/features/masks/mask-coverage'
import { sha256Hex } from '@/lib/sha256'

/** A mask as a render key sees it: each image part names its image's content hash instead of its library id. */
export function maskIdentity(
  mask: Mask,
  hashes: ReadonlyMap<string, string>,
): unknown {
  const steps: unknown[] = []
  for (const step of mask.steps) steps.push(stepIdentity(step, hashes))
  return { density: mask.density, painting: mask.painting ?? null, steps }
}

function stepIdentity(
  step: MaskStep,
  hashes: ReadonlyMap<string, string>,
): unknown {
  if (step.op !== 'image') return step
  const { sourceId, ...placement } = step.image
  const contentHash = hashes.get(sourceId)
  if (contentHash === undefined)
    throw new MaskInputError(
      `The content of the mask's image ${sourceId} is not known.`,
    )
  return { ...step, image: { ...placement, contentHash } }
}

/** A hash of everything that decides a mask's picture, by Web Crypto, so the server and the browser make the same key: equal keys mean an equal mask. */
export async function maskKey(
  mask: Mask,
  hashes: ReadonlyMap<string, string>,
): Promise<string> {
  return sha256Hex(JSON.stringify(maskIdentity(mask, hashes)))
}
