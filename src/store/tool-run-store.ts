import { create } from 'zustand'

/** An AI tool at work on a document. */
export interface ToolRun {
  documentId: string
  /** What it is doing, for its progress. */
  label: string
  /** How far, from 0 to 1. */
  fraction: number
}

interface ToolRunData {
  runs: Readonly<Record<string, ToolRun | undefined>>
  /** Why the last run failed, by the run's key. */
  problems: Readonly<Record<string, string | undefined>>
}

interface ToolRunActions {
  setRun: (key: string, run: ToolRun | undefined) => void
  setProblem: (key: string, problem: string | undefined) => void
}

export type ToolRunState = ToolRunData & ToolRunActions

export const INITIAL_TOOL_RUN_STATE: Readonly<ToolRunData> = {
  runs: {},
  problems: {},
}

/** The AI tool runs on this page, kept apart from the panels that start them, so a run goes on after its tool is closed. */
export const useToolRunStore = create<ToolRunState>()((set) => ({
  ...INITIAL_TOOL_RUN_STATE,
  setRun: (key, run) => {
    set(({ runs }) => ({ runs: { ...runs, [key]: run } }))
  },
  setProblem: (key, problem) => {
    set(({ problems }) => ({ problems: { ...problems, [key]: problem } }))
  },
}))
