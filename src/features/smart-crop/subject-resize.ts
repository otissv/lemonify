import { AiToolId } from '@/features/ai/ai-tools'
import type { AiWork } from '@/features/ai/ai-tools'
import { OnnxRunsOn, defaultOnnxModel } from '@/lib/ai/onnx-catalogue'

/** The resize position that crops to the subject U²-Net finds (AI tools decision 56), beside Sharp's own Entropy and Attention. */
export const SUBJECT_POSITION = 'subject'

/** How the Position control and the docs name it. */
export const SUBJECT_LABEL = 'Subject (AI): the main subject'

const RESIZE = 'resize'
const COVER = 'cover'
const NEEDS_SIZE = 'Subject (AI) needs a width and a height.'
const NEEDS_COVER = 'Subject (AI) crops, so its fit must be Cover.'

/** The step's op and options, as a Sharp step and a planned one both have them. */
interface SharpOptions {
  op: string
  options: Readonly<Record<string, unknown>>
}

/** Whether a Sharp step is a Subject (AI) resize. */
export function isSubjectResize(step: SharpOptions): boolean {
  return step.op === RESIZE && step.options.position === SUBJECT_POSITION
}

function isGiven(value: unknown): boolean {
  return value !== undefined && value !== null
}

/** Why a Subject (AI) resize cannot crop, in plain words, or undefined when it can: it crops to a shape, so it needs both sides and the Cover fit. */
export function subjectResizeProblem(
  options: Readonly<Record<string, unknown>>,
): string | undefined {
  if (!isGiven(options.width) || !isGiven(options.height)) return NEEDS_SIZE
  if (isGiven(options.fit) && options.fit !== COVER) return NEEDS_COVER
  return undefined
}

/** The options Sharp resizes with once the matte has said where the subject is: the same, without the subject as the position. */
export function withoutSubject<Value>(
  options: Readonly<Record<string, Value>>,
): Record<string, Value> {
  const { position: _position, ...rest } = options
  return rest
}

/** The model a Subject (AI) resize runs: U²-Net, the same file on the server and in the browser (AI tools decisions 55 and 58). */
export function subjectModel(): string {
  return defaultOnnxModel(AiToolId.Saliency, OnnxRunsOn.Server).name
}

/** The AI work a Subject (AI) resize waits on: U²-Net's matte of the picture before it (decision 59). */
export function subjectWork(): AiWork {
  return { tool: AiToolId.Saliency, settings: { model: subjectModel() } }
}
