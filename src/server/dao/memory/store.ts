import type { CaptionRecord } from '../caption-dao.ts'
import type { LutRecord } from '../lut-dao.ts'
import type {
  RecipeEntryRecord,
  RecipeKey,
  RecipeRecord,
} from '../recipe-dao.ts'
import type { DocumentRecord, HistoryEntryRecord } from '../document-dao.ts'
import type { SourceRecord } from '../source-dao.ts'
import type { ChosenScript, TextRecord } from '../text-dao.ts'
import type { StrokeRecord } from '../../painting/stroke-records.ts'

/** A recipe with its Edit history and the other LUTs its steps use. */
export type StoredRecipe = {
  recipe: RecipeRecord
  entries: RecipeEntryRecord[]
  usedLuts: ReadonlySet<string>
}

/** What `MemoryStore.recipes` keeps a recipe under. */
export function recipeKeyOf({ lutId, ownerId }: RecipeKey): string {
  return JSON.stringify([lutId, ownerId])
}

/** The data the in-memory DAOs share, so a Source knows which Documents and Workflows use it. */
export class MemoryStore {
  readonly sources = new Map<string, SourceRecord>()
  readonly documents = new Map<string, DocumentRecord>()
  /** Each Document's place in its owner's own order, by Document id. */
  readonly documentPlaces = new Map<string, number>()
  readonly entries = new Map<string, HistoryEntryRecord[]>()
  /** The Sources each Document uses, by Document id. */
  readonly operands = new Map<string, Set<string>>()
  /** The strokes painted on each Document's pixel layers, by Document id and then stroke id. */
  readonly strokes = new Map<string, Map<string, StrokeRecord>>()
  /** The Portrait focus depths each Document keeps, by Document id and then digest (AI tools decision 40). */
  readonly depths = new Map<string, Map<string, Uint8Array>>()
  /** Search by meaning's numbers of each Source, by Source id and then model; null for a picture the model could not read (AI tools decision 79). */
  readonly embeddings = new Map<string, Map<string, Float32Array | null>>()
  /** Each Source's caption, by Source id (AI tools decisions 85 to 91). */
  readonly captions = new Map<string, CaptionRecord>()
  /** The text read in each Source, by Source id (AI tools decisions 92 to 98). */
  readonly texts = new Map<string, TextRecord>()
  /** The script each person reads text with, by owner id (AI tools decision 93). */
  readonly textScripts = new Map<string, ChosenScript>()
  readonly luts = new Map<string, LutRecord>()
  /** The LUTs each Document and each Workflow uses, by its id. */
  readonly documentLuts = new Map<string, Set<string>>()
  readonly workflowLuts = new Map<string, Set<string>>()
  /** The recipes of LUTs, by `recipeKeyOf` (LUT lab decision 2). */
  readonly recipes = new Map<string, StoredRecipe>()
  /** The Sources each Workflow uses, by Workflow id. */
  readonly workflowOperands = new Map<string, Set<string>>()
}
