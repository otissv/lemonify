import type { SourceSummary } from '@/features/documents/document'

/** How a library search found a picture (AI tools decision 81). */
export enum MatchedBy {
  /** Its file name holds every word of the search. */
  Name = 'name',
  /** Its caption holds every word of the search (AI tools decision 90). */
  Caption = 'caption',
  /** The text read in it holds every word of the search (AI tools decision 96). */
  Text = 'text',
  /** Its picture is close in meaning to the search, or to the picture "More like this" started from. */
  Meaning = 'meaning',
}

/** A picture a search found, how, and for a meaning match its score: 1 at best. */
export type LibraryMatch = {
  source: SourceSummary
  by: MatchedBy
  score: number | null
}

/** What a search or "More like this" found (AI tools decisions 81 to 83). */
export type LibrarySearchResults = {
  /** Name matches first, then caption matches, then read text matches, each newest first, then meaning matches, closest first. */
  matches: LibraryMatch[]
  /** How many pictures cannot be found by meaning yet. */
  waiting: number
  /** Why meaning matches are missing, or null. */
  notice: string | null
}
