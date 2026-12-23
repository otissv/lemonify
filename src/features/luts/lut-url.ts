import { API_PREFIX } from '@/features/api/api-address'
import type { LutFormat } from '@/features/luts/lut-export'

/** Where the browser reads a stored LUT, the person's own or a standard one. */
export function lutUrl(id: string): string {
  return `${API_PREFIX}/luts/${encodeURIComponent(id)}/file`
}

/** Where a library LUT downloads as a file in this format. */
export function lutFileUrl(id: string, format: LutFormat): string {
  return `${lutUrl(id)}?format=${format}`
}
