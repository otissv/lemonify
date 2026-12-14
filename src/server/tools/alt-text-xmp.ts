const XML_ESCAPES: Readonly<Record<string, string>> = {
  '&': '&amp;',
  '<': '&lt;',
  '>': '&gt;',
  '"': '&quot;',
  "'": '&apos;',
}

function escaped(text: string): string {
  return text.replace(
    /[&<>"']/g,
    (character) => XML_ESCAPES[character] ?? character,
  )
}

function languageAlternative(tag: string, text: string): string {
  return `<${tag}><rdf:Alt><rdf:li xml:lang="x-default">${text}</rdf:li></rdf:Alt></${tag}>`
}

/**
 * XMP that carries a picture's caption as its alt text (AI tools decision
 * 90): in IPTC's Alt Text (Accessibility) field, which publishing tools read
 * as the picture's alt text, and as its Dublin Core description.
 */
export function altTextXmp(altText: string): string {
  const text = escaped(altText)
  return [
    '<?xpacket begin="\uFEFF" id="W5M0MpCehiHzreSzNTczkc9d"?>',
    '<x:xmpmeta xmlns:x="adobe:ns:meta/">',
    '<rdf:RDF xmlns:rdf="http://www.w3.org/1999/02/22-rdf-syntax-ns#">',
    '<rdf:Description rdf:about=""',
    ' xmlns:dc="http://purl.org/dc/elements/1.1/"',
    ' xmlns:Iptc4xmpCore="http://iptc.org/std/Iptc4xmpCore/1.0/xmlns/">',
    languageAlternative('Iptc4xmpCore:AltTextAccessibility', text),
    languageAlternative('dc:description', text),
    '</rdf:Description>',
    '</rdf:RDF>',
    '</x:xmpmeta>',
    '<?xpacket end="w"?>',
  ].join('')
}
