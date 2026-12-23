/** The bytes of a picture the browser sent as base64. */
export function pictureBytes(base64: string): Uint8Array {
  return Buffer.from(base64, 'base64')
}
