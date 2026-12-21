import sharp from 'sharp'

const RGB = 3

/** The picture file could not be read as a picture, so a model can never work it out; the model itself is fine. */
export class UnreadablePictureError extends Error {
  constructor(options?: ErrorOptions) {
    super('The picture could not be read.', options)
    this.name = 'UnreadablePictureError'
  }
}

/** How a model takes a picture: a square of `size`, each channel scaled to 0-1 then normalised by its mean and spread. */
export type PictureNormalisation = {
  size: number
  mean: readonly [number, number, number]
  std: readonly [number, number, number]
}

/** The picture as a model takes it: upright, flattened on white, stretched to its square with a cubic filter, normalised per channel, laid out NCHW. */
export async function normalisedPicture(
  file: string,
  { size, mean, std }: PictureNormalisation,
): Promise<Float32Array> {
  const { data, info } = await sharp(file)
    .rotate()
    .flatten({ background: '#ffffff' })
    .resize(size, size, { fit: 'fill', kernel: 'cubic' })
    .removeAlpha()
    .raw()
    .toBuffer({ resolveWithObject: true })
    .catch((error: unknown) => {
      throw new UnreadablePictureError({ cause: error })
    })
  if (info.channels !== RGB || info.width !== size || info.height !== size)
    throw new UnreadablePictureError()
  const plane = size * size
  const input = new Float32Array(RGB * plane)
  for (let pixel = 0; pixel < plane; pixel += 1) {
    for (let channel = 0; channel < RGB; channel += 1) {
      const value = (data[pixel * RGB + channel] ?? 0) / 255
      input[channel * plane + pixel] =
        (value - (mean[channel] ?? 0)) / (std[channel] ?? 1)
    }
  }
  return input
}
