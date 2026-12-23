import { appApi } from '@/features/api/app-api'
import type {
  TextScriptChange,
  TextScriptView,
} from '@/features/sources/picture-text'

export function getTextScript(signal?: AbortSignal): Promise<TextScriptView> {
  return appApi.textScript.get(undefined, { signal })
}

export function saveTextScript(
  change: TextScriptChange,
): Promise<TextScriptView> {
  return appApi.textScript.save(change)
}
