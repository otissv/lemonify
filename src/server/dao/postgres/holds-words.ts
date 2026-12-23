/** Whether a column (first value) holds every one of the words (second value), which are in lower case; one with nothing in it holds none. */
export const HOLDS_WORDS = `(
  select coalesce(bool_and(strpos(lower(coalesce(??, '')), word) > 0), true)
  from unnest(?::text[]) as word
)`
