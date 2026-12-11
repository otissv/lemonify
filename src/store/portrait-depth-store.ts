import { create } from 'zustand'

import type { DepthRunPhase } from '@/features/portrait-focus/portrait-depth-run'

/** A depth being worked out for a Portrait focus step. */
export interface DepthRun {
  documentId: string
  phase: DepthRunPhase
  fraction: number
}

interface PortraitDepthState {
  /** The depth runs, by the Portrait focus step they are for. */
  runs: Readonly<Record<string, DepthRun>>
  /** Why the last run of a step failed, by step. */
  failures: Readonly<Record<string, string>>
  setRun: (stepId: string, run: DepthRun | undefined) => void
  setFailure: (stepId: string, failure: string | undefined) => void
}

function without<T>(
  record: Readonly<Record<string, T>>,
  key: string,
): Record<string, T> {
  const { [key]: _gone, ...rest } = record
  return rest
}

/** The Portrait focus depths being worked out on this page (AI tools decisions 25 and 30), and why the last one failed. */
export const usePortraitDepthStore = create<PortraitDepthState>((set) => ({
  runs: {},
  failures: {},
  setRun: (stepId, run) => {
    set(({ runs }) => ({
      runs:
        run === undefined ? without(runs, stepId) : { ...runs, [stepId]: run },
    }))
  },
  setFailure: (stepId, failure) => {
    set(({ failures }) => ({
      failures:
        failure === undefined
          ? without(failures, stepId)
          : { ...failures, [stepId]: failure },
    }))
  },
}))
