import path from 'node:path'

import type { ModelLicence } from '../../src/lib/models/pinned.ts'

/** The generated page that credits the models whose licence requires it. */
export const MODEL_CREDITS_DOC = path.resolve('doc/model-credits.md')

/**
 * Licences of the models `pin-models.ts` pins, checked by hand on
 * 2026-12-08 against each model's source (OpenComic AI's LICENSE_MODELS,
 * OpenModelDB, or the upstream repository). Every pinned model needs an
 * entry, so a model added upstream is not pinned until its licence is
 * checked. Upscayl's own models are byte-identical to the models named in
 * their entries.
 */

const OPENCOMIC_AI_LICENCE_RECORD: ModelLicence = {
  name: 'CC-BY-4.0',
  author: 'Oleguer Llopart Mora',
  source: 'https://github.com/ollm/opencomic-ai-training',
}

/** OpenComic AI's own models share one licence; their names all start with this. */
export const OPENCOMIC_AI_PREFIX = 'opencomic-ai-'

export const OPENCOMIC_AI_LICENCE = OPENCOMIC_AI_LICENCE_RECORD

export const MODEL_LICENCES_BY_NAME: Readonly<Record<string, ModelLicence>> = {
  realcugan: {
    name: 'MIT',
    author: 'bilibili',
    source: 'https://github.com/bilibili/ailab/tree/main/Real-CUGAN',
  },
  'realesr-animevideov3': {
    name: 'BSD-3-Clause',
    author: 'Xintao Wang',
    source: 'https://github.com/xinntao/Real-ESRGAN',
  },
  'realesrgan-x4plus': {
    name: 'BSD-3-Clause',
    author: 'Xintao Wang',
    source: 'https://github.com/xinntao/Real-ESRGAN',
  },
  'realesrgan-x4plus-anime': {
    name: 'BSD-3-Clause',
    author: 'Xintao Wang',
    source: 'https://github.com/xinntao/Real-ESRGAN',
  },
  'realesrnet-x4plus': {
    name: 'BSD-3-Clause',
    author: 'Xintao Wang',
    source: 'https://github.com/xinntao/Real-ESRGAN',
  },
  'waifu2x-models-cunet': {
    name: 'MIT',
    author: 'nagadomi',
    source: 'https://github.com/nagadomi/waifu2x',
  },
  'waifu2x-models-upconv': {
    name: 'MIT',
    author: 'nagadomi',
    source: 'https://github.com/nagadomi/waifu2x',
  },
  '4x-WTP-ColorDS': {
    name: 'CC-BY-4.0',
    author: 'umzi.x.dead',
    source: 'https://openmodeldb.info/models/4x-WTP-ColorDS',
  },
  'AI-Forever_x4plus': {
    name: 'BSD-3-Clause',
    author: 'ai-forever',
    source: 'https://github.com/ai-forever/Real-ESRGAN',
  },
  '4xNomosWebPhoto_esrgan': {
    name: 'CC-BY-4.0',
    author: 'Helaman',
    source: 'https://openmodeldb.info/models/4x-NomosWebPhoto-esrgan',
  },
  '4xHFA2k': {
    name: 'CC-BY-4.0',
    author: 'Helaman',
    source: 'https://openmodeldb.info/models/4x-HFA2k',
  },
  '4xLSDIRCompactC3': {
    name: 'CC-BY-4.0',
    author: 'Helaman',
    source: 'https://openmodeldb.info/models/4x-LSDIRCompactC3',
  },
  '4xLSDIRplusC': {
    name: 'CC-BY-4.0',
    author: 'Helaman',
    source: 'https://openmodeldb.info/models/4x-LSDIRplusC',
  },
  '4x_NMKD-Siax_200k': {
    name: 'WTFPL',
    author: 'Nmkd',
    source: 'https://openmodeldb.info/models/4x-NMKD-Siax-CX',
  },
  '4xNomos8kSC': {
    name: 'CC-BY-4.0',
    author: 'Helaman',
    source: 'https://openmodeldb.info/models/4x-Nomos8kSC',
  },
  RealESRGAN_General_WDN_x4_v3: {
    name: 'BSD-3-Clause',
    author: 'Xintao Wang',
    source: 'https://github.com/xinntao/Real-ESRGAN',
  },
  RealESRGAN_General_x4_v3: {
    name: 'BSD-3-Clause',
    author: 'Xintao Wang',
    source: 'https://github.com/xinntao/Real-ESRGAN',
  },
  '1x_NMKD-Jaywreck3-Lite_320k': {
    name: 'WTFPL',
    author: 'Nmkd',
    source: 'https://openmodeldb.info/models/1x-NMKD-Jaywreck3-Lite',
  },
  '1x_NMKD-Jaywreck3-Soft-Lite_320k': {
    name: 'WTFPL',
    author: 'Nmkd',
    source: 'https://openmodeldb.info/models/1x-NMKD-Jaywreck3-Soft-Lite',
  },
  '1x_JPEGDestroyerV2_96000G': {
    name: 'GPL-3.0-only',
    author: 'BlackScout',
    source: 'https://openmodeldb.info/models/1x-JPEGDestroyer',
  },
  'upscayl-standard-4x': {
    name: 'BSD-3-Clause',
    author: 'Xintao Wang',
    source: 'https://github.com/xinntao/Real-ESRGAN',
  },
  'upscayl-lite-4x': {
    name: 'BSD-3-Clause',
    author: 'Xintao Wang',
    source: 'https://github.com/xinntao/Real-ESRGAN',
  },
  'high-fidelity-4x': {
    name: 'CC-BY-4.0',
    author: 'Helaman',
    source: 'https://openmodeldb.info/models/4x-HFA2k',
  },
  'digital-art-4x': {
    name: 'BSD-3-Clause',
    author: 'Xintao Wang',
    source: 'https://github.com/xinntao/Real-ESRGAN',
  },
}

/**
 * Models OpenComic AI ships that Lemonify leaves out: not open
 * (CC BY-NC-SA 4.0), or no licence could be found.
 */
export const EXCLUDED_MODELS: ReadonlySet<string> = new Set([
  'remacri-4x',
  'ultrasharp-4x',
  'uniscale_restore_x4',
  '1x-SaiyaJin-DeJpeg',
  'ultramix-balanced-4x',
  '4xInt-RemAnime',
  'unknown-2.0.1',
  '1x_halftone_patch_060000_G',
  '1x_wtp_descreenton_compact',
])

export class MissingModelLicenceError extends Error {
  constructor(name: string) {
    super(
      `No licence is recorded for model "${name}". Check it and add it to scripts/images/model-licences.ts, or exclude the model.`,
    )
    this.name = 'MissingModelLicenceError'
  }
}

export function licenceFor(name: string): ModelLicence {
  if (name.startsWith(OPENCOMIC_AI_PREFIX)) return OPENCOMIC_AI_LICENCE
  const licence = MODEL_LICENCES_BY_NAME[name]
  if (!licence) throw new MissingModelLicenceError(name)
  return licence
}
