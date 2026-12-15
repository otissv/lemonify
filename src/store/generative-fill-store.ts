import { create } from 'zustand'

import type { ObjectArea } from '@/features/ai/object-area'

/** A fill that was added: where, what was painted, the prompt and the seed it came out of. */
export interface LastFill {
  layerId: string
  area: ObjectArea
  prompt: string
  seed: number
}

/** Generative fill on one document: the prompt being written, and the last fill, which "Try again" fills again with a new seed. */
export interface GenerativeFillDocument {
  prompt: string
  lastFill?: LastFill
}

interface GenerativeFillData {
  documents: Readonly<Record<string, GenerativeFillDocument | undefined>>
}

interface GenerativeFillActions {
  setPrompt: (documentId: string, prompt: string) => void
  filled: (documentId: string, fill: LastFill) => void
}

export type GenerativeFillState = GenerativeFillData & GenerativeFillActions

export const INITIAL_GENERATIVE_FILL_STATE: Readonly<GenerativeFillData> = {
  documents: {},
}

/**
 * Generative fill's prompt and last fill, per document (AI tools decision
 * 104), kept apart from the area it shares with Object removal. It is about
 * the screen only, so it is never saved; what was filled is saved as the new
 * layer.
 */
export const useGenerativeFillStore = create<GenerativeFillState>()((set) => ({
  ...INITIAL_GENERATIVE_FILL_STATE,
  setPrompt: (documentId, prompt) => {
    set(({ documents }) => ({
      documents: {
        ...documents,
        [documentId]: { ...documents[documentId], prompt },
      },
    }))
  },
  filled: (documentId, fill) => {
    set(({ documents }) => ({
      documents: {
        ...documents,
        [documentId]: {
          prompt: documents[documentId]?.prompt ?? fill.prompt,
          lastFill: fill,
        },
      },
    }))
  },
}))
