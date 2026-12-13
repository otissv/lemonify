import sharp from 'sharp'

import type { PlanSubjectResize } from '@/features/pipeline/plan/plan-steps'
import { subjectBox, subjectRegion } from '@/lib/images/subject-crop'
import { sharpOpSchema } from '@/lib/images/sharp/ops'
import type { SharpOp } from '@/lib/images/sharp/ops'

import { fromRaw, toRaw } from './raw-pixels.ts'
import type { RawImage } from './raw-pixels.ts'

/** The kept matte as one grey per pixel of the picture, stretched over it as the model's own output is. */
async function matteOver(file: string, picture: RawImage): Promise<Uint8Array> {
  const data = await sharp(file)
    .extractChannel(0)
    .resize(picture.width, picture.height, { fit: 'fill' })
    .raw()
    .toBuffer()
  return new Uint8Array(data.buffer, data.byteOffset, data.byteLength)
}

/** The part of the picture Attention crops in, and the resize that crops it (AI tools decision 57). */
export interface SubjectCrop {
  region: RawImage
  op: SharpOp
}

/**
 * Cuts out where Attention chooses the crop of a Subject (AI) resize: the
 * region around the subject the kept matte shows, widened to the crop's size
 * (`subjectRegion`), with the cover resize that then crops and scales it,
 * its position Attention. Without a subject the region is the whole picture.
 */
export async function subjectCrop(
  picture: RawImage,
  step: PlanSubjectResize,
): Promise<SubjectCrop> {
  const op = sharpOpSchema.parse({
    ...step.options,
    op: 'resize',
    fit: 'cover',
    position: 'attention',
  })
  if (op.op !== 'resize' || op.width === undefined || op.height === undefined)
    throw new RangeError('A Subject (AI) resize needs a width and a height.')
  const greys = await matteOver(step.matte, picture)
  const box = subjectRegion(
    picture,
    subjectBox(greys, picture.width, picture.height),
    { width: op.width, height: op.height },
  )
  const region = await toRaw(fromRaw(picture).extract(box))
  return { region, op }
}
