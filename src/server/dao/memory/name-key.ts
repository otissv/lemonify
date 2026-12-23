const DIGITS = 20

/** A name as lists are sorted by it: numbers count as numbers, so 2 comes before 10, as the database's own order has it. */
export function nameKey(name: string): string {
  return name
    .toLowerCase()
    .replace(/\d+/g, (number) => number.padStart(DIGITS, '0'))
}
