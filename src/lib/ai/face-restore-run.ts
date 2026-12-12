import type { FaceRestoreModel } from './face-restore-catalogue.ts'
import {
  FACE_EDGE,
  FACE_SIZE,
  FaceBlend,
  detectedFaces,
  detectorInput,
  faceAlignment,
  faceInput,
  keptFaces,
} from './face-restore.ts'
import type { DetectorOutputs } from './face-restore.ts'

/** The models a run calls, and how it reports and stops; the server and the browser each give their own. */
export interface FaceRestoreRun {
  detect(input: Float32Array): Promise<DetectorOutputs>
  restore(input: Float32Array): Promise<Float32Array>
  /** Called before each face; throws to stop the run there. */
  beforeFace(): void
  /** How many of the faces are done, from 0 to 1. */
  onWork(fraction: number): void
}

export interface RgbaPicture {
  pixels: Uint8Array
  width: number
  height: number
}

/**
 * The picture with each face found restored and blended back (AI tools
 * decisions 42, 43 and 45), as RGBA with its own transparency, run the same
 * way on the server and in the browser. A Strength of 0 or a picture with no
 * faces gives the picture back as it was, without running the restoring model.
 */
export async function restoredFaces(
  model: FaceRestoreModel,
  { pixels, width, height }: RgbaPicture,
  strength: number,
  run: FaceRestoreRun,
): Promise<Uint8Array> {
  if (strength === 0) {
    run.onWork(1)
    return pixels.slice()
  }
  const finder = detectorInput(pixels, width, height, model.detector.input.size)
  const faces = keptFaces(
    detectedFaces(
      await run.detect(finder.input),
      model.detector.input.size,
      finder.scale,
    ),
  )
  const { size } = model.input
  const blend = new FaceBlend(
    pixels,
    width,
    height,
    strength,
    size,
    (FACE_EDGE * size) / FACE_SIZE,
  )
  for (const [index, face] of faces.entries()) {
    run.beforeFace()
    const toFace = faceAlignment(face.landmarks, size)
    blend.add(
      toFace,
      await run.restore(faceInput(pixels, width, height, toFace, size)),
    )
    run.onWork((index + 1) / faces.length)
  }
  run.onWork(1)
  return blend.result()
}
