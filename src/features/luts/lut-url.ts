import type { LutFormat } from '@/features/luts/lut-export'

/** Where the browser reads one of the User's stored LUTs. */
export function lutUrl(id: string): string {
  return `/api/luts/${encodeURIComponent(id)}`
}

/** Where a library LUT downloads as a file in this format. */
export function lutFileUrl(id: string, format: LutFormat): string {
  return `${lutUrl(id)}/${format}`
}
