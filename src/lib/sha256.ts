function hex(bytes: ArrayBuffer): string {
  let text = ''
  for (const byte of new Uint8Array(bytes)) {
    text += byte.toString(16).padStart(2, '0')
  }
  return text
}

/** The SHA-256 of the text's UTF-8 bytes, in lowercase hex, by Web Crypto, which the server and the browser both have. */
export async function sha256Hex(text: string): Promise<string> {
  const bytes = new TextEncoder().encode(text)
  return hex(await crypto.subtle.digest('SHA-256', bytes))
}
