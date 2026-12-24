/** A picture as the JSON answers carry it. */
export function base64Of(picture: Uint8Array): string {
  return Buffer.from(picture).toString('base64')
}

/** The bytes of a file that came in base64, as an upload reads them. */
export async function* bytesOf(base64: string): AsyncGenerator<Uint8Array> {
  yield Buffer.from(base64, 'base64')
}
