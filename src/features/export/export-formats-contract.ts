import { z } from 'zod'

import { endpoint } from '@/features/api/endpoint'
import { ExportFormat } from '@/features/export/export-settings'

export const exportFormatsContract = {
  list: endpoint({
    method: 'GET',
    path: '/export-formats',
    tags: ['Results'],
    summary: 'The formats this server can export an image in',
  }).output(z.array(z.enum(ExportFormat))),
}
