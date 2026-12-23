/** A pattern for `ilike` that finds `text` anywhere, with the characters that mean something in a pattern taken as they are. */
export function containing(text: string): string {
  return `%${text.replace(/[\\%_]/g, (character) => `\\${character}`)}%`
}
