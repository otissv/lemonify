import { canvasOfSize } from '@/features/pipeline/canvas'
import {
  DocumentChangeSchema,
  InvalidChangeError,
  applyChange,
  planChange,
} from '@/features/pipeline/document-change'
import type {
  DocumentChange,
  HistoryPatch,
} from '@/features/pipeline/document-change'
import { stepKeptOutOfLut } from '@/features/pipeline/lut-export-steps'
import { createPipeline } from '@/features/pipeline/pipeline'
import type { Pipeline, PipelineStep } from '@/features/pipeline/pipeline'

/** The changes a recipe takes: those that are about its list of colour steps, and not about a picture. */
const RECIPE_CHANGES: ReadonlySet<DocumentChange['type']> = new Set([
  'add-step',
  'remove-step',
  'move-step',
  'group-steps',
  'ungroup',
  'set-options',
  'set-lut',
  'set-enabled',
  'set-blend',
  'reset-step',
  'restore-step',
  'rename-step',
] as const)

const NOT_FOR_RECIPES = 'The recipe of a LUT cannot take that change.'

function isRecipeChange({ type }: Pick<DocumentChange, 'type'>): boolean {
  return RECIPE_CHANGES.has(type)
}

/** One edit of a LUT's recipe: a change a document takes too, and recorded the same way. */
export const RecipeChangeSchema = DocumentChangeSchema.refine(
  isRecipeChange,
  NOT_FOR_RECIPES,
)

/** A LUT acts on colours and not on a picture, so the size of a recipe's canvas means nothing. */
const RECIPE_CANVAS = canvasOfSize(1, 1)

/** A recipe's steps as the pipeline the editor and its changes work on. */
export function recipePipeline(steps: ReadonlyArray<PipelineStep>): Pipeline {
  return createPipeline(RECIPE_CANVAS, [...steps])
}

function requireRecipeChange(change: DocumentChange): void {
  if (!isRecipeChange(change)) throw new InvalidChangeError(NOT_FOR_RECIPES)
}

/** Refuses steps a LUT cannot hold (LUT lab decision 2), those that are off included. */
function requireColourSteps({ steps }: Pipeline): void {
  const kept = stepKeptOutOfLut(steps)
  if (kept === undefined) return
  throw new InvalidChangeError(
    `${kept.name} cannot be in a LUT's recipe. ${kept.reason}`,
  )
}

/** Applies a change to a recipe, checking that a LUT can hold the result. Used for redo and undo too. */
export function applyRecipeChange(
  recipe: Pipeline,
  change: DocumentChange,
): Pipeline {
  requireRecipeChange(change)
  const next = applyChange(recipe, change)
  requireColourSteps(next)
  return next
}

/** The new recipe and the Edit history patch for a change, or null when the change leaves the recipe as it was. */
export function planRecipeChange(
  recipe: Pipeline,
  change: DocumentChange,
): { pipeline: Pipeline; patch: HistoryPatch } | null {
  requireRecipeChange(change)
  const planned = planChange(recipe, change)
  if (planned !== null) requireColourSteps(planned.pipeline)
  return planned
}
