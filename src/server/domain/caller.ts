import type { Through } from '@/features/activity/activity'

/** What someone acts through: the website, the command line, or a key or agent of theirs. */
export type Caller = {
  through: Through
  /** The key or agent; null for the website and the command line. */
  by: { id: string; name: string } | null
}
