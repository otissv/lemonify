import { describe, expect, it } from 'vitest'

import {
  findTextScript,
  textDetectorFiles,
  textReadingManifest,
  textScriptChoices,
  textScriptFiles,
  textScriptIds,
} from './text-reading-catalogue'

const REPO =
  'https://huggingface.co/monkt/paddleocr-onnx/resolve/7b02d0a30a07ba2b92ad1ff5a8941ae2c633de65/'

describe('the text reading catalogue (AI tools decisions 92, 93 and 97)', () => {
  it("pins PP-OCRv3's small text finder at commit 7b02d0a by SHA-256, with PaddlePaddle's Apache 2.0 licence file", () => {
    const { detector, licenceFile, licence } = textReadingManifest()
    expect(detector.file).toEqual({
      name: 'det.onnx',
      url: `${REPO}detection/v3/det.onnx`,
      sha256:
        'ee40e80071ba3a320d4efda75f3e22047a7d049e9bf7bcaaf9daea23fc21b935',
      bytes: 2429873,
    })
    expect(licenceFile).toEqual({
      name: 'LICENSE',
      url: 'https://raw.githubusercontent.com/PaddlePaddle/PaddleOCR/5cf92330404ea5860077b488557bdce2268e980e/LICENSE',
      sha256:
        '3840c5c0c61c294264d2dd77b8777be6ddd90121ef4e0e64abcd22edea581d6e',
      bytes: 11376,
    })
    expect(licence.name).toBe('Apache-2.0')
    expect(textDetectorFiles().map(({ name }) => name)).toEqual([
      'det.onnx',
      'LICENSE',
    ])
  })

  it('reads Latin script by default, with its PP-OCRv5 reader and dictionary pinned', () => {
    const { defaultScript } = textReadingManifest()
    expect(defaultScript).toBe('latin')
    const latin = findTextScript('latin')
    expect(latin?.file).toMatchObject({
      url: `${REPO}languages/latin/rec.onnx`,
      sha256:
        '614ffc2d6d3902d360fad7f1b0dd455ee45e877069d14c4e51a99dc4ef144409',
    })
    expect(latin?.dictionary.url).toBe(`${REPO}languages/latin/dict.txt`)
    if (latin === undefined) throw new Error('No Latin script.')
    expect(textScriptFiles(latin).map(({ name }) => name)).toEqual([
      'latin-rec.onnx',
      'latin-dict.txt',
    ])
  })

  it('lists every script a person can choose, each file named apart so they share one folder', () => {
    const ids = textScriptIds()
    expect(ids).toEqual([
      'latin',
      'english',
      'chinese',
      'eslav',
      'greek',
      'arabic',
      'hindi',
      'korean',
      'tamil',
      'telugu',
      'thai',
    ])
    expect(new Set(ids).size).toBe(ids.length)
    const names = new Set<string>()
    for (const script of textReadingManifest().scripts)
      for (const file of textScriptFiles(script)) names.add(file.name)
    expect(names.size).toBe(ids.length * 2)
    expect(findTextScript('klingon')).toBeUndefined()
  })

  it('shows each script by its name and languages, with no file details', () => {
    const latin = textScriptChoices().find(({ id }) => id === 'latin')
    expect(latin).toEqual({
      id: 'latin',
      name: findTextScript('latin')?.name,
      languages: findTextScript('latin')?.languages,
    })
    expect(textScriptChoices()).toHaveLength(textScriptIds().length)
  })

  it('keeps only lines read with confidence 0.93 or more, as the trial measured', () => {
    expect(textReadingManifest().reader).toEqual({
      height: 48,
      maxWidth: 3200,
      minConfidence: 0.93,
    })
  })
})
