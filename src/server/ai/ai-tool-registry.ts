import { createHash } from 'node:crypto'

import { AI_TOOLS, AiToolId } from '@/features/ai/ai-tools'
import type {
  AiCatalogue,
  AiToolSettings,
  AiToolSummary,
} from '@/features/ai/ai-tools'

import { ValidationError } from '../errors.ts'
import type { AiEngine, AiStepEngine } from './ai-engine.ts'

/** A tool the server can run: what the client knows, plus the engine and how its images batch. */
export interface AiToolEntry {
  summary: AiToolSummary
  engine: AiEngine
  /** Images whose steps give equal keys can run in one batch. */
  batchKey(settings: AiToolSettings): string
  /** A lower cap than the configured batch size, for tools that need one. */
  maxBatch?: number
  /** The models an AI step's tool offers; a mask tool has none to choose. */
  catalogue?: () => Promise<AiCatalogue>
  /** The tool needs the graphics card to itself: every other engine frees its graphics memory before it runs (AI tools decision 101). */
  holdsGpuAlone?: true
}

/** Batching by identical settings, which is right for any tool that has one model load per settings. */
export function batchBySettings(
  tool: AiToolId,
): (settings: AiToolSettings) => string {
  return (settings) => `${tool}:${JSON.stringify(sortedEntries(settings))}`
}

function sortedEntries(settings: AiToolSettings): Array<[string, unknown]> {
  return Object.entries(settings).sort(([a], [b]) => a.localeCompare(b))
}

/**
 * The AI tools the server can run. Adding a tool is one entry here and, when
 * its engine is new, one `AiEngine`; nothing else in the server changes.
 */
export class AiToolRegistry {
  readonly #entries: ReadonlyMap<AiToolId, AiToolEntry>

  constructor(entries: ReadonlyArray<AiToolEntry>) {
    this.#entries = new Map(entries.map((entry) => [entry.summary.id, entry]))
  }

  get(tool: AiToolId): AiToolEntry {
    const entry = this.#entries.get(tool)
    if (entry === undefined) {
      throw new ValidationError(`The AI tool "${tool}" is not available.`)
    }
    return entry
  }

  list(): AiToolSummary[] {
    return [...this.#entries.values()].map((entry) => entry.summary)
  }

  /** The models a tool offers and which one a new step starts with. */
  async catalogue(tool: AiToolId): Promise<AiCatalogue> {
    const { catalogue } = this.get(tool)
    if (catalogue === undefined)
      throw new ValidationError(
        `The AI tool "${tool}" is not a step and has no models to choose.`,
      )
    return catalogue()
  }

  /** Lets every engine but `tool`'s free the graphics memory its loaded models hold. */
  async releaseGpuExcept(tool: AiToolId): Promise<void> {
    const own = this.get(tool).engine
    const engines = new Set<AiEngine>()
    for (const entry of this.#entries.values())
      if (entry.engine !== own) engines.add(entry.engine)
    for (const engine of engines) await engine.releaseGpu?.()
  }

  /** Lets each engine free what it holds, such as loaded models. */
  async close(): Promise<void> {
    const engines = new Set<AiEngine>()
    for (const entry of this.#entries.values()) engines.add(entry.engine)
    for (const engine of engines) await engine.close?.()
  }
}

export function upscaleEntry(engine: AiStepEngine): AiToolEntry {
  return {
    summary: AI_TOOLS[AiToolId.Upscale],
    engine,
    batchKey: batchBySettings(AiToolId.Upscale),
    catalogue: () => engine.catalogue(AiToolId.Upscale),
  }
}

/** Denoise, on its ONNX engine (AI tools decisions 35 and 36): an AI step whose output is the denoised picture, with the models its catalogue offers. */
export function denoiseEntry(engine: AiStepEngine): AiToolEntry {
  return {
    summary: AI_TOOLS[AiToolId.Denoise],
    engine,
    batchKey: batchBySettings(AiToolId.Denoise),
    catalogue: () => engine.catalogue(AiToolId.Denoise),
  }
}

/** Face restoration, on its ONNX engine (AI tools decisions 41 and 42): an AI step whose output is the picture with its faces restored, with the models its catalogue offers. */
export function faceRestoreEntry(engine: AiStepEngine): AiToolEntry {
  return {
    summary: AI_TOOLS[AiToolId.FaceRestore],
    engine,
    batchKey: batchBySettings(AiToolId.FaceRestore),
    catalogue: () => engine.catalogue(AiToolId.FaceRestore),
  }
}

/** Colourise, on its ONNX engine (AI tools decisions 60 and 62): an AI step whose output is the picture in colour, with the models its catalogue offers. */
export function colouriseEntry(engine: AiStepEngine): AiToolEntry {
  return {
    summary: AI_TOOLS[AiToolId.Colourise],
    engine,
    batchKey: batchBySettings(AiToolId.Colourise),
    catalogue: () => engine.catalogue(AiToolId.Colourise),
  }
}

/** Deblur, on its ONNX engine (AI tools decisions 65, 66 and 68): an AI step whose output is the sharpened picture, with a model for each kind of blur. */
export function deblurEntry(engine: AiStepEngine): AiToolEntry {
  return {
    summary: AI_TOOLS[AiToolId.Deblur],
    engine,
    batchKey: batchBySettings(AiToolId.Deblur),
    catalogue: () => engine.catalogue(AiToolId.Deblur),
  }
}

/** Low-light enhance, on its ONNX engine (AI tools decisions 71 and 73): an AI step whose output is the brightened picture, with the models its catalogue offers. */
export function lowLightEntry(engine: AiStepEngine): AiToolEntry {
  return {
    summary: AI_TOOLS[AiToolId.LowLight],
    engine,
    batchKey: batchBySettings(AiToolId.LowLight),
    catalogue: () => engine.catalogue(AiToolId.LowLight),
  }
}

/** Click to select, on the segmentation engine (AI tools decisions 12 and 13): its output is a matte for a layer's mask. Each set of clicks is a batch of its own. */
export function clickSelectEntry(engine: AiEngine): AiToolEntry {
  return {
    summary: AI_TOOLS[AiToolId.ClickSelect],
    engine,
    batchKey: batchBySettings(AiToolId.ClickSelect),
  }
}

/** Batching by a fingerprint of the settings rather than the settings themselves, for tools whose settings hold an area image. */
function batchByFingerprint(
  tool: AiToolId,
): (settings: AiToolSettings) => string {
  return (settings) =>
    `${tool}:${createHash('sha256')
      .update(JSON.stringify(sortedEntries(settings)))
      .digest('hex')}`
}

/** Object removal, on the inpainting engine (AI tools decisions 16 and 19): its output is a new pixel layer. Each area is a batch of its own, keyed by a fingerprint of its settings rather than the area itself. */
export function objectRemovalEntry(engine: AiEngine): AiToolEntry {
  return {
    summary: AI_TOOLS[AiToolId.ObjectRemoval],
    engine,
    batchKey: batchByFingerprint(AiToolId.ObjectRemoval),
  }
}

/** Generative fill, on Kandinsky 2.2 (AI tools decisions 99 to 106): its output is a new pixel layer. Each fill is a batch of its own, keyed by a fingerprint of its settings, and it holds the GPU alone while it runs (decision 101). */
export function generativeFillEntry(engine: AiEngine): AiToolEntry {
  return {
    summary: AI_TOOLS[AiToolId.GenerativeFill],
    engine,
    batchKey: batchByFingerprint(AiToolId.GenerativeFill),
    holdsGpuAlone: true,
  }
}

/** Depth map, on the ONNX engine (AI tools decisions 21 and 23): its output is how near each pixel is, for a layer's mask. */
export function depthMapEntry(engine: AiEngine): AiToolEntry {
  return {
    summary: AI_TOOLS[AiToolId.DepthMap],
    engine,
    batchKey: batchBySettings(AiToolId.DepthMap),
  }
}

/** Sky selection, on the ONNX engine (AI tools decisions 31 and 33): its output is the sky, for a layer's mask. */
export function skySelectionEntry(engine: AiEngine): AiToolEntry {
  return {
    summary: AI_TOOLS[AiToolId.SkySelection],
    engine,
    batchKey: batchBySettings(AiToolId.SkySelection),
  }
}

/** Person selection, on the ONNX engine (AI tools decisions 46 to 48): its output is the people, for a layer's mask. */
export function personSelectionEntry(engine: AiEngine): AiToolEntry {
  return {
    summary: AI_TOOLS[AiToolId.PersonSelection],
    engine,
    batchKey: batchBySettings(AiToolId.PersonSelection),
  }
}

/** Face selection, on the ONNX engine (AI tools decisions 50 to 54): its output is an ellipse over each face, for a layer's mask. */
export function faceSelectionEntry(engine: AiEngine): AiToolEntry {
  return {
    summary: AI_TOOLS[AiToolId.FaceSelection],
    engine,
    batchKey: batchBySettings(AiToolId.FaceSelection),
  }
}

/** Smart crop's U²-Net, on the ONNX engine (AI tools decisions 55 and 59): its output is the matte a Subject (AI) resize crops by. */
export function saliencyEntry(engine: AiEngine): AiToolEntry {
  return {
    summary: AI_TOOLS[AiToolId.Saliency],
    engine,
    batchKey: batchBySettings(AiToolId.Saliency),
  }
}

/** Remove background, on the ONNX engine (AI tools decisions 1 and 2): its output is a matte for a layer's mask. */
export function removeBackgroundEntry(engine: AiEngine): AiToolEntry {
  return {
    summary: AI_TOOLS[AiToolId.RemoveBackground],
    engine,
    batchKey: batchBySettings(AiToolId.RemoveBackground),
  }
}
