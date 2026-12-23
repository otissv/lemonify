import type { AiWork } from '@/features/ai/ai-tools'
import type {
  AiStepPicture,
  AiStepResultSave,
  KeptResult,
} from '@/features/ai/browser-ai-step'
import { appApi } from '@/features/api/app-api'

type AiStepPlace = { documentId: string; stepId: string }

/** The tool and settings of the AI step first in line, so the switches can say whether it runs in this browser (AI tools decision 38). */
export function pendingAiStepTool({
  documentId,
  stepId,
}: AiStepPlace): Promise<AiWork> {
  return appApi.aiSteps.work({ params: { id: documentId, stepId } })
}

export function aiStepPicture({
  documentId,
  stepId,
}: AiStepPlace): Promise<AiStepPicture> {
  return appApi.aiSteps.picture({ params: { id: documentId, stepId } })
}

/** Keeps what this browser worked out as the step's result (decision 38). */
export function saveAiStepResult({
  documentId,
  stepId,
  ...body
}: AiStepResultSave): Promise<KeptResult> {
  return appApi.aiSteps.save({ params: { id: documentId, stepId }, body })
}
