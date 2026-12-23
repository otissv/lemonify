import { z } from 'zod'

import { AiToolId } from '../../../src/features/ai/ai-tools.ts'
import type {
  AiCatalogue,
  AiToolSummary,
} from '../../../src/features/ai/ai-tools.ts'
import { defineAppCommand } from '../app-command.ts'

const ID_COLUMN = 12
const NAME_COLUMN = 44

function formatTools({ tools }: { tools: AiToolSummary[] }): string {
  if (tools.length === 0) return 'No AI tools are available.'
  const lines: string[] = []
  for (const tool of tools) {
    lines.push(
      `${tool.id.padEnd(ID_COLUMN)}${tool.label}  (${tool.pool}, makes ${tool.output})`,
    )
  }
  return lines.join('\n')
}

const BLUR_COLUMN = 8

function mark(chosen: boolean): string {
  return chosen ? '* ' : '  '
}

function modelLines(catalogue: AiCatalogue): string[] {
  const lines: string[] = []
  switch (catalogue.tool) {
    case AiToolId.Upscale:
      for (const model of catalogue.models)
        lines.push(
          `${mark(model.name === catalogue.defaultModel)}${model.name.padEnd(NAME_COLUMN)}${model.category}  ${model.scales.join(',')}x`,
        )
      return lines
    case AiToolId.Denoise:
    case AiToolId.FaceRestore:
    case AiToolId.Colourise:
    case AiToolId.LowLight:
      for (const model of catalogue.models)
        lines.push(
          `${mark(model.name === catalogue.defaultModel)}${model.name.padEnd(NAME_COLUMN)}${model.description}`,
        )
      return lines
    case AiToolId.Deblur:
      for (const model of catalogue.models)
        lines.push(
          `${mark(model.blur === catalogue.defaultBlur)}${model.blur.padEnd(BLUR_COLUMN)}${model.name.padEnd(NAME_COLUMN)}${model.description}`,
        )
      return lines
  }
}

function formatCatalogue({
  catalogue,
}: {
  tool: AiToolId
  catalogue: AiCatalogue
}): string {
  const starts =
    catalogue.tool === AiToolId.Deblur
      ? '* the blur a new step starts with'
      : '* the model a new step starts with'
  return [...modelLines(catalogue), '', starts].join('\n')
}

export const aiToolsCommand = defineAppCommand({
  name: 'ai tools',
  summary: 'List the AI tools a step can run',
  synopsis: '',
  help: `Lists the AI tools the server can run, as the Tools panel's AI group shows\nthem. Add one to a document with 'document step add <id> --ai <tool>'.`,
  shape: {},
  async run({ app }) {
    const offers = await app.aiTools.list()
    return { tools: offers.map(({ tool }) => tool) }
  },
  format: formatTools,
})

export const aiCatalogueCommand = defineAppCommand({
  name: 'ai catalogue',
  summary: "List an AI tool's models and the one a new step starts with",
  synopsis: '<tool>',
  help: `Lists the models an AI tool offers, with the scales each supports for\nUpscale and the blur each takes away for Deblur, and marks the one a new step\nstarts with, as the step's settings panel offers them. Tools: ${Object.values(AiToolId).join(', ')}.`,
  shape: { tool: z.enum(AiToolId) },
  positionals: ['tool'],
  async run({ app, options }) {
    return {
      tool: options.tool,
      catalogue: await app.aiTools.catalogue(options.tool),
    }
  },
  format: formatCatalogue,
})
