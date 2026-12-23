import { describe, expect, it } from 'vitest'

import type { DocumentView } from '@/features/documents/document'
import type { HistoryPatch } from '@/features/pipeline/document-change'
import { EMPTY_EDIT_HISTORY } from '@/features/pipeline/edit-history'
import type { EditHistory } from '@/features/pipeline/edit-history'
import {
  canRedoNow,
  canUndoNow,
  replayPending,
  shownPipeline,
  shownWorkflow,
  withConfirmed,
} from '@/features/pipeline/pipeline-session'
import type {
  DocumentSession,
  WorkflowSession,
} from '@/features/pipeline/pipeline-session'
import { createSharpStep } from '@/features/pipeline/pipeline'
import { pipelineOf } from '@/test/pipelines'
import { workflowDefinition } from '@/test/workflow-fixtures'
import type { WorkflowView } from '@/features/workflows/workflow-view'

type Step = ReturnType<typeof createSharpStep>

function history(
  undo: HistoryPatch[],
  redo: HistoryPatch[] = [],
  beyond: Partial<
    Pick<EditHistory<HistoryPatch>, 'undoBeyond' | 'redoBeyond'>
  > = {},
): EditHistory<HistoryPatch> {
  return { undo, redo, undoBeyond: false, redoBeyond: false, ...beyond }
}

/** The entry adding `step` at `index`, as the server records it. */
function added(step: Step, index: number): HistoryPatch {
  return {
    forward: { type: 'add-step', step, index },
    inverse: { type: 'remove-step', stepId: step.id },
  }
}

function view(
  steps: Step[],
  edits: EditHistory<HistoryPatch> = history([], [createdRedo]),
): DocumentView {
  return {
    id: 'd1',
    name: 'One',
    source: {
      id: 's1',
      fileName: 'one.png',
      mediaType: 'image/png',
      bytes: 1,
      width: 10,
      height: 10,
    },
    sources: [],
    pipeline: pipelineOf(...steps),
    revision: 3,
    detailsRevision: 0,
    used: [],
    canUndo: edits.undo.length > 0,
    canRedo: edits.redo.length > 0,
    history: edits,
    createdAt: '2026-01-01T00:00:00.000Z',
    updatedAt: '2026-01-01T00:00:00.000Z',
  }
}

const createdRedo = added(createSharpStep('sharpen'), 0)

function session(
  steps: Step[],
  pending: DocumentSession['pending'],
  edits?: EditHistory<HistoryPatch>,
): DocumentSession {
  return {
    kind: 'document',
    confirmed: view(steps, edits),
    pending,
    syncing: false,
  }
}

const UNDO = { kind: 'undo' } as const
const REDO = { kind: 'redo' } as const

describe('shownPipeline', () => {
  it('is the confirmed pipeline when nothing is waiting', () => {
    const blur = createSharpStep('blur')
    expect(shownPipeline(session([blur], [])).steps).toEqual([blur])
  })

  it('applies waiting changes in order, before the server has answered', () => {
    const blur = createSharpStep('blur')
    const flip = createSharpStep('flip')
    const shown = shownPipeline(
      session(
        [blur],
        [
          {
            id: 1,
            op: {
              kind: 'change',
              change: { type: 'add-step', step: flip, index: 1 },
            },
          },
          {
            id: 2,
            op: {
              kind: 'change',
              change: { type: 'remove-step', stepId: blur.id },
            },
          },
        ],
      ),
    )
    expect(shown.steps.map(({ id }) => id)).toEqual([flip.id])
  })

  it('undoes and redoes at once from the Edit history sent with the document', () => {
    const blur = createSharpStep('blur')
    const flip = createSharpStep('flip')
    const edits = history([added(flip, 1)])

    const undone = shownPipeline(
      session([blur, flip], [{ id: 1, op: UNDO }], edits),
    )
    const redone = shownPipeline(
      session(
        [blur, flip],
        [
          { id: 1, op: UNDO },
          { id: 2, op: REDO },
        ],
        edits,
      ),
    )

    expect(undone.steps).toEqual([blur])
    expect(redone.steps).toEqual([blur, flip])
  })

  it('undoes a change that is still waiting, and the one before it', () => {
    const blur = createSharpStep('blur')
    const flip = createSharpStep('flip')
    const shown = shownPipeline(
      session(
        [blur],
        [
          {
            id: 1,
            op: {
              kind: 'change',
              change: { type: 'add-step', step: flip, index: 1 },
            },
          },
          { id: 2, op: UNDO },
          { id: 3, op: UNDO },
        ],
        history([added(blur, 0)]),
      ),
    )
    expect(shown.steps).toEqual([])
  })

  it('records nothing for a change that changes nothing, as the server does', () => {
    const blur = createSharpStep('blur')
    const flip = createSharpStep('flip')
    const shown = shownPipeline(
      session(
        [blur, flip],
        [
          {
            id: 1,
            op: {
              kind: 'change',
              change: { type: 'move-step', stepId: flip.id, to: 1 },
            },
          },
          { id: 2, op: UNDO },
        ],
        history([added(flip, 1)]),
      ),
    )
    expect(shown.steps).toEqual([blur])
  })

  it('stops at an undo beyond the entries it was sent, whose result only the server knows', () => {
    const blur = createSharpStep('blur')
    const flip = createSharpStep('flip')
    const shown = shownPipeline(
      session(
        [blur],
        [
          { id: 1, op: UNDO },
          {
            id: 2,
            op: {
              kind: 'change',
              change: { type: 'add-step', step: flip, index: 1 },
            },
          },
        ],
        history([], [], { undoBeyond: true }),
      ),
    )
    expect(shown.steps).toEqual([blur])
  })
})

describe('canUndoNow and canRedoNow', () => {
  it('follow the server when nothing is waiting', () => {
    const idle = session([], [])
    expect(canUndoNow(idle)).toBe(false)
    expect(canRedoNow(idle)).toBe(true)
  })

  it('follow the undo and redo that are waiting', () => {
    const flip = createSharpStep('flip')
    const undone = session(
      [flip],
      [{ id: 1, op: UNDO }],
      history([added(flip, 0)]),
    )
    const redone = session(
      [flip],
      [
        { id: 1, op: UNDO },
        { id: 2, op: REDO },
      ],
      history([added(flip, 0)]),
    )

    expect(canUndoNow(undone)).toBe(false)
    expect(canRedoNow(undone)).toBe(true)
    expect(canUndoNow(redone)).toBe(true)
    expect(canRedoNow(redone)).toBe(false)
  })

  it('leave an undo or redo beyond the entries sent to the server', () => {
    const beyond = session(
      [],
      [{ id: 1, op: UNDO }],
      history([], [], { undoBeyond: true }),
    )
    expect(canUndoNow(beyond)).toBe(true)
    expect(canRedoNow(beyond)).toBe(true)
  })

  it('can undo a change that is waiting, and cannot redo after it', () => {
    const waiting = session(
      [],
      [
        {
          id: 1,
          op: {
            kind: 'change',
            change: {
              type: 'add-step',
              step: createSharpStep('flip'),
              index: 0,
            },
          },
        },
      ],
    )
    expect(canUndoNow(waiting)).toBe(true)
    expect(canRedoNow(waiting)).toBe(false)
  })
})

describe('replayPending', () => {
  const blur = createSharpStep('blur')
  const flip = createSharpStep('flip')
  const base = (
    steps: Step[],
    edits: EditHistory<HistoryPatch> = history([]),
  ) => ({
    kind: 'document' as const,
    pipeline: pipelineOf(...steps),
    history: edits,
  })
  const add = (id: number, step: typeof blur, index: number) => ({
    id,
    op: { kind: 'change', change: { type: 'add-step', step, index } } as const,
  })

  it('keeps edits that still apply, in order', () => {
    const pending = [add(1, blur, 0), add(2, flip, 1)]

    expect(replayPending(base([]), pending)).toEqual({ pending, dropped: 0 })
  })

  it('keeps edits that apply on top of what the other tab did', () => {
    const remove = {
      id: 1,
      op: { kind: 'change', change: { type: 'remove-step', stepId: blur.id } },
    } as const

    expect(replayPending(base([blur, flip]), [remove])).toEqual({
      pending: [remove],
      dropped: 0,
    })
  })

  it('drops an edit whose step is gone, and says how many', () => {
    const remove = {
      id: 1,
      op: { kind: 'change', change: { type: 'remove-step', stepId: blur.id } },
    } as const
    const keep = add(2, flip, 0)

    expect(replayPending(base([]), [remove, keep])).toEqual({
      pending: [keep],
      dropped: 1,
    })
  })

  it('checks each edit against the ones kept before it', () => {
    const second = {
      id: 2,
      op: { kind: 'change', change: { type: 'remove-step', stepId: blur.id } },
    } as const
    const first = add(1, blur, 0)

    expect(replayPending(base([]), [first, second]).dropped).toBe(0)
    expect(replayPending(base([]), [second, first])).toEqual({
      pending: [first],
      dropped: 1,
    })
  })

  it('keeps an undo or redo only while there is something to undo or redo', () => {
    const undo = { id: 1, op: UNDO }
    const redo = { id: 2, op: REDO }

    expect(replayPending(base([]), [undo, redo])).toEqual({
      pending: [],
      dropped: 2,
    })
    expect(
      replayPending(base([blur], history([added(blur, 0)])), [undo]),
    ).toEqual({
      pending: [undo],
      dropped: 0,
    })
    expect(
      replayPending(base([], history([], [added(blur, 0)])), [redo]),
    ).toEqual({
      pending: [redo],
      dropped: 0,
    })
  })

  it('knows an edit makes undo possible and redo not', () => {
    const undo = { id: 2, op: UNDO }
    const redo = { id: 3, op: REDO }
    const redoable = history([], [added(flip, 0)])

    expect(
      replayPending(base([], redoable), [add(1, blur, 0), undo]).pending,
    ).toEqual([add(1, blur, 0), undo])
    expect(replayPending(base([], redoable), [add(1, blur, 0), redo])).toEqual({
      pending: [add(1, blur, 0)],
      dropped: 1,
    })
  })

  it('checks the edits after an undo or redo against what it did', () => {
    const undo = { id: 1, op: UNDO }
    const gone = {
      id: 2,
      op: { kind: 'change', change: { type: 'remove-step', stepId: blur.id } },
    } as const
    const kept = add(3, flip, 0)

    expect(
      replayPending(base([blur], history([added(blur, 0)])), [
        undo,
        gone,
        kept,
      ]),
    ).toEqual({ pending: [undo, kept], dropped: 1 })
  })

  it('drops an undo whose inverse no longer applies to the newer state', () => {
    const undo = { id: 1, op: UNDO }

    expect(replayPending(base([], history([added(blur, 0)])), [undo])).toEqual({
      pending: [],
      dropped: 1,
    })
  })

  it('keeps everything after an undo beyond the entries sent, which only the server can judge', () => {
    const undo = { id: 1, op: UNDO }
    const unknown = {
      id: 2,
      op: { kind: 'change', change: { type: 'remove-step', stepId: 'nope' } },
    } as const

    expect(
      replayPending(base([], history([], [], { undoBeyond: true })), [
        undo,
        unknown,
      ]),
    ).toEqual({ pending: [undo, unknown], dropped: 0 })
  })

  it('does nothing for nothing waiting', () => {
    expect(replayPending(base([]), [])).toEqual({ pending: [], dropped: 0 })
  })
})

function workflowView(inputs: string[] = []): WorkflowView {
  return {
    id: 'w1',
    name: 'Flow',
    ...workflowDefinition(),
    inputs,
    revision: 2,
    detailsRevision: 0,
    used: [],
    canUndo: false,
    canRedo: false,
    history: EMPTY_EDIT_HISTORY,
    createdAt: '2026-01-01T00:00:00.000Z',
    updatedAt: '2026-01-01T00:00:00.000Z',
  }
}

function workflowSession(
  pending: WorkflowSession['pending'],
  inputs: string[] = [],
): WorkflowSession {
  return {
    kind: 'workflow',
    confirmed: workflowView(inputs),
    pending,
    syncing: false,
  }
}

describe('a workflow session', () => {
  const setInputs = (id: number, sourceIds: string[]) => ({
    id,
    op: { kind: 'change', change: { type: 'set-inputs', sourceIds } } as const,
  })

  it('shows the inputs, the output and the pipeline with the waiting changes applied', () => {
    const flip = createSharpStep('flip')
    const shown = shownWorkflow(
      workflowSession([
        setInputs(1, ['a', 'b']),
        {
          id: 2,
          op: {
            kind: 'change',
            change: { type: 'add-step', step: flip, index: 1 },
          },
        },
      ]),
    )
    expect(shown.inputs).toEqual(['a', 'b'])
    expect(shown.pipeline.steps.map(({ id }) => id)).toContain(flip.id)
    expect(shownPipeline(workflowSession([])).steps).toHaveLength(1)
  })

  it('can undo what is waiting and follows the server otherwise', () => {
    expect(canUndoNow(workflowSession([]))).toBe(false)
    expect(canUndoNow(workflowSession([setInputs(1, ['a'])]))).toBe(true)
    expect(canRedoNow(workflowSession([setInputs(1, ['a'])]))).toBe(false)
  })

  it('undoes a workflow change at once, inputs and all', () => {
    const view = workflowView(['a'])
    const undoable: WorkflowSession = {
      kind: 'workflow',
      confirmed: {
        ...view,
        used: [],
        canUndo: true,
        history: {
          ...EMPTY_EDIT_HISTORY,
          undo: [
            {
              forward: { type: 'set-inputs', sourceIds: ['a'] },
              inverse: { type: 'set-inputs', sourceIds: [] },
            },
          ],
        },
      },
      pending: [{ id: 1, op: UNDO }],
      syncing: false,
    }

    expect(shownWorkflow(undoable).inputs).toEqual([])
    expect(canRedoNow(undoable)).toBe(true)
  })

  it('replays waiting changes on a newer workflow, dropping those that no longer apply', () => {
    const view = workflowView(['a'])
    const stale = {
      id: 1,
      op: { kind: 'change', change: { type: 'remove-step', stepId: 'gone' } },
    } as const
    const keep = setInputs(2, ['a', 'b'])
    expect(
      replayPending(
        {
          kind: 'workflow',
          definition: {
            pipeline: view.pipeline,
            canvasSize: view.canvasSize,
            inputs: view.inputs,
            output: view.output,
          },
          history: EMPTY_EDIT_HISTORY,
        },
        [stale, keep],
      ),
    ).toEqual({ pending: [keep], dropped: 1 })
  })
})

describe('a document session', () => {
  it('refuses a change only a workflow has, as one that does not apply', () => {
    const waiting = session(
      [],
      [
        {
          id: 1,
          op: { kind: 'change', change: { type: 'set-inputs', sourceIds: [] } },
        },
      ],
    )
    expect(() => shownPipeline(waiting)).toThrow()
  })
})

describe('withConfirmed', () => {
  it('replaces the confirmed state of the same kind and ignores the other kind', () => {
    const doc = session([], [])
    const next = { ...view([]), revision: 9 }
    expect(
      withConfirmed(doc, { kind: 'document', view: next }).confirmed,
    ).toEqual(next)
    expect(withConfirmed(doc, { kind: 'workflow', view: workflowView() })).toBe(
      doc,
    )
  })
})
