/** A picture as the JSON answers carry it. */
export function base64Of(picture: Uint8Array): string {
  return Buffer.from(picture).toString('base64')
}
