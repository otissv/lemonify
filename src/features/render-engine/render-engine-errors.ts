/** Something went wrong in a browser engine. */
export class RenderEngineError extends Error {
  override name = 'RenderEngineError'
}

/** No engine is running, so the canvas uses the server previews (decision 13). */
export class EngineUnavailableError extends RenderEngineError {
  override name = 'EngineUnavailableError'
}

/** The GPU device or context was lost while it was being used. */
export class EngineLostError extends RenderEngineError {
  override name = 'EngineLostError'
}

/** A render request that cannot be drawn as asked. */
export class RenderPlanError extends RenderEngineError {
  override name = 'RenderPlanError'
}

/** A picture bigger than the GPU can hold, or with no pixels. */
export class TextureSizeError extends RenderEngineError {
  override name = 'TextureSizeError'
}

/** More texture memory than the limit, with nothing left that can be freed (decision 17). */
export class TextureMemoryError extends RenderEngineError {
  override name = 'TextureMemoryError'
}

/** A render needs images or strokes it was not sent and does not keep: the sender gives them and asks again. */
export class UnsentNodesError extends RenderPlanError {
  override name = 'UnsentNodesError'

  constructor(readonly keys: ReadonlyArray<string>) {
    super(
      `The render needs pictures it was not sent and does not keep: ${keys.join(', ')}.`,
    )
  }
}

const ERRORS_BY_NAME: Readonly<
  Record<string, new (message: string) => RenderEngineError>
> = {
  RenderEngineError,
  EngineUnavailableError,
  EngineLostError,
  RenderPlanError,
  TextureSizeError,
  TextureMemoryError,
}

/** The engine error a worker reported, as the same class on this side; any other error becomes a RenderEngineError. */
export function engineErrorFrom(
  name: string,
  message: string,
): RenderEngineError {
  const ErrorClass = ERRORS_BY_NAME[name] ?? RenderEngineError
  return new ErrorClass(message)
}
