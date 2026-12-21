import { NO_WEBGPU, runsInBrowser } from '@/features/ai/ai-run-place'
import type { AiToolId } from '@/features/ai/ai-tools'
import { useWebGpu } from '@/features/ai/use-web-gpu'
import { useUiStore } from '@/store/ui-store'

/** Where an AI tool runs, from the switches kept in this browser (AI tools decision 7), and why it cannot run there. */
export function useAiRunPlace(tool: AiToolId): {
  browser: boolean
  blocked: string | undefined
} {
  const global = useUiStore((state) => state.aiRunPlace)
  const choices = useUiStore((state) => state.aiToolRunChoices)
  const webGpu = useWebGpu()
  const browser = runsInBrowser(tool, global, choices)
  return {
    browser,
    blocked: browser && webGpu === false ? NO_WEBGPU : undefined,
  }
}
