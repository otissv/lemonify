import { onnxModelManifest } from '../ai/onnx-catalogue.ts'
import { modelManifest } from './upscale-models.ts'
import type { ModelLicence, ModelLicenceName } from '../models/pinned.ts'

/**
 * Credit for the models Lemonify runs (AI tools decision 8): only the models
 * whose licence requires it, CC BY 4.0, are listed, each with its authors, a
 * link to where it is published and the licence named. No other model is
 * listed, and licences are shown nowhere else. The models are used as
 * published, so there are no changes to indicate.
 */

/** The licences that require credit, with how each is named and linked. */
const CREDIT_LICENCES: Readonly<
  Partial<Record<ModelLicenceName, { label: string; url: string }>>
> = {
  'CC-BY-4.0': {
    label: 'CC BY 4.0',
    url: 'https://creativecommons.org/licenses/by/4.0/',
  },
}

export interface CreditedModel {
  name: string
  description: string
  author: string
  licence: string
  licenceUrl: string
  source: string
  /** What was changed from the work as published; absent when it is used as published. */
  changes?: string
}

interface LicensedModel {
  name: string
  description: string
  licence: ModelLicence
}

function creditOf(model: LicensedModel): CreditedModel | undefined {
  const licence = CREDIT_LICENCES[model.licence.name]
  if (licence === undefined) return undefined
  return {
    name: model.name,
    description: model.description,
    author: model.licence.author,
    licence: licence.label,
    licenceUrl: licence.url,
    source: model.licence.source,
  }
}

/** The models that must be credited, from every catalogue (Upscale's, then the ONNX tools'), in catalogue order. */
export function creditedModels(): CreditedModel[] {
  const credited: CreditedModel[] = []
  for (const model of [
    ...modelManifest().models,
    ...onnxModelManifest().models,
  ]) {
    const credit = creditOf(model)
    if (credit !== undefined) credited.push(credit)
  }
  return credited
}

function creditRow(model: CreditedModel): string {
  return `| \`${model.name}\` | ${model.description} | ${model.author} | [${model.licence}](${model.licenceUrl}) | [source](${model.source}) |`
}

/** The text of `doc/model-credits.md`; `scripts/images/pin-models.ts` writes it. */
export function modelCreditsMarkdown(): string {
  const lines = [
    '# Model credits',
    '',
    'Generated from the model catalogues by `scripts/images/pin-models.ts`; do not edit by hand.',
    '',
    'The models below are licensed under CC BY 4.0, which requires credit. Lemonify downloads and runs them unchanged. The same list is under Help > Credits on the website and `pnpm images credits` on the command line.',
    '',
    '| Model | Name | Author | Licence | Source |',
    '|---|---|---|---|---|',
  ]
  for (const model of creditedModels()) lines.push(creditRow(model))
  return `${lines.join('\n')}\n`
}
