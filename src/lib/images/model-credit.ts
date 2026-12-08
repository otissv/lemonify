import path from 'node:path'

import { modelManifest } from './upscale-models.ts'
import type { ModelLicenceName, PinnedModel } from './upscale-models.ts'

/**
 * Credit for the models Lemonify runs. CC BY 4.0 requires the author, the
 * licence with a link to it, and where the work came from; every model is
 * credited the same way, whatever its licence, so no front door has to
 * decide which ones need it. The models are used as published (no changes
 * to indicate).
 */

export const LICENCE_DETAILS: Readonly<
  Record<ModelLicenceName, { label: string; url: string }>
> = {
  'CC-BY-4.0': {
    label: 'CC BY 4.0',
    url: 'https://creativecommons.org/licenses/by/4.0/',
  },
  'BSD-3-Clause': {
    label: 'BSD 3-Clause',
    url: 'https://opensource.org/license/bsd-3-clause',
  },
  MIT: { label: 'MIT', url: 'https://opensource.org/license/mit' },
  WTFPL: { label: 'WTFPL', url: 'https://www.wtfpl.net/about/' },
  'GPL-3.0-only': {
    label: 'GPL 3.0',
    url: 'https://www.gnu.org/licenses/gpl-3.0.html',
  },
}

/** The generated page that credits every model, kept in step by a test. */
export const MODEL_CREDITS_DOC = path.resolve('doc/model-credits.md')

export interface ModelCredit {
  text: string
  licence: string
  licenceUrl: string
  author: string
  source: string
}

export function modelCredit(
  model: Pick<PinnedModel, 'description' | 'licence'>,
): ModelCredit {
  const { label, url } = LICENCE_DETAILS[model.licence.name]
  return {
    text: `${model.description} by ${model.licence.author}, licensed under ${label}`,
    licence: label,
    licenceUrl: url,
    author: model.licence.author,
    source: model.licence.source,
  }
}

function creditRow(model: PinnedModel): string {
  const credit = modelCredit(model)
  return `| \`${model.name}\` | ${model.description} | ${credit.author} | [${credit.licence}](${credit.licenceUrl}) | [source](${credit.source}) |`
}

/** The text of `doc/model-credits.md`; `scripts/images/pin-models.ts` writes it. */
export function modelCreditsMarkdown(): string {
  const lines = [
    '# Model credits',
    '',
    'Generated from `src/lib/images/upscale-models.json` by `scripts/images/pin-models.ts`; do not edit by hand.',
    '',
    'Lemonify downloads and runs these models unchanged. Each is credited to its author under its licence, with a link to where it is published.',
    '',
    '| Model | Name | Author | Licence | Source |',
    '|---|---|---|---|---|',
  ]
  for (const model of modelManifest().models) lines.push(creditRow(model))
  return `${lines.join('\n')}\n`
}
