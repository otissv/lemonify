// @vitest-environment node
import sharp from 'sharp'
import { describe, expect, it } from 'vitest'

import { altTextXmp } from './alt-text-xmp.ts'

async function xmpOf(
  format: 'jpeg' | 'png' | 'webp',
  altText: string,
): Promise<string> {
  const encoded = await sharp({
    create: { width: 4, height: 4, channels: 3, background: '#336699' },
  })
    .toFormat(format)
    .withXmp(altTextXmp(altText))
    .toBuffer()
  return (await sharp(encoded).metadata()).xmpAsString ?? ''
}

describe('altTextXmp (AI tools decision 90)', () => {
  it.each(['jpeg', 'png', 'webp'] as const)(
    'puts the caption in IPTC alt text and the description of a %s',
    async (format) => {
      const xmp = await xmpOf(format, 'A large bridge over a body of water.')
      expect(xmp).toContain(
        '<Iptc4xmpCore:AltTextAccessibility><rdf:Alt><rdf:li xml:lang="x-default">A large bridge over a body of water.</rdf:li>',
      )
      expect(xmp).toContain(
        '<dc:description><rdf:Alt><rdf:li xml:lang="x-default">A large bridge over a body of water.</rdf:li>',
      )
    },
  )

  it('escapes the characters XML gives a meaning to, and keeps other text as it is', async () => {
    const xmp = await xmpOf('png', 'Tom & "Jerry" <3 café')
    expect(xmp).toContain('Tom &amp; &quot;Jerry&quot; &lt;3 café')
    expect(xmp).not.toContain('<3')
  })
})
