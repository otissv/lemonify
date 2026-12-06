// @vitest-environment node
import { readFileSync } from 'node:fs'
import path from 'node:path'

import { describe, expect, it } from 'vitest'

import { COMMANDS } from './commands/index.ts'

const ROOT = path.resolve(import.meta.dirname, '../..')
/** Flags every command takes, read by the CLI itself rather than a command. */
const GLOBAL_FLAGS = new Set(['json', 'job', 'user', 'help', 'progress'])

/** The text under a heading, up to the next heading of the same or a higher level. */
function section(file: string, heading: string): string {
  const text = readFileSync(path.join(ROOT, file), 'utf8')
  const start = text.indexOf(`${heading}\n`)
  if (start < 0) throw new Error(`${file} has no "${heading}".`)
  const level = heading.split(' ')[0] ?? '#'
  const rest = text.slice(start + heading.length)
  const next = rest.search(new RegExp(`\n#{1,${level.length}} `))
  return next < 0 ? rest : rest.slice(0, next)
}

/** Each `lemonify …` line of the section's code blocks, with the command it names and the flags it gives. */
function invocations(
  text: string,
): Array<{ line: string; name: string; flags: string[] }> {
  const found: Array<{ line: string; name: string; flags: string[] }> = []
  const names = COMMANDS.map((command) => command.name).sort(
    (a, b) => b.length - a.length,
  )
  for (const block of text.match(/```[a-z]*\n[\s\S]*?```/g) ?? []) {
    for (const line of block.split('\n')) {
      const call = line.trim().match(/^lemonify (.+)$/)?.[1]
      if (call === undefined) continue
      const name = names.find((each) => call.startsWith(`${each} `)) ?? ''
      const flags = [...call.matchAll(/--([a-z-]+)/g)].map((m) => m[1] ?? '')
      found.push({ line, name, flags })
    }
  }
  return found
}

/** The usage and help of a command, which lists every flag it takes. */
function usageOf(name: string): string {
  return COMMANDS.find((each) => each.name === name)?.usage ?? ''
}

describe('the painting guide for agents (agent painting section 5)', () => {
  const guides = [
    ['skills/images-cli/SKILL.md', '## Painting'],
    ['doc/cli.md', '### Painting with an agent'],
  ] as const

  for (const [file, heading] of guides) {
    it(`in ${file} names only commands and flags that exist`, () => {
      const calls = invocations(section(file, heading))

      expect(calls.length).toBeGreaterThan(0)
      for (const call of calls) {
        expect(call.name, call.line).not.toBe('')
        const usage = usageOf(call.name)
        for (const flag of call.flags) {
          expect(
            usage.includes(`--${flag}`) || GLOBAL_FLAGS.has(flag),
            `--${flag} in ${call.line}`,
          ).toBe(true)
        }
      }
    })

    it(`in ${file} covers the coordinate model, strokes and shapes, sampling and the paint-then-preview loop`, () => {
      const text = section(file, heading)
      const used = new Set(invocations(text).map((call) => call.name))

      for (const name of [
        'document step coordinates',
        'document sample',
        'document step paint',
        'document undo',
      ]) {
        expect(used.has(name), name).toBe(true)
      }
      for (const words of [
        '--shape',
        '--preview-crop',
        '--preview-grid',
        'own coordinates',
      ]) {
        expect(text, words).toContain(words)
      }
    })
  }

  it('gives JSON examples that parse', () => {
    const text = section('skills/images-cli/SKILL.md', '## Painting')
    const blocks = text.match(/```json\n([\s\S]*?)```/g) ?? []

    expect(blocks.length).toBeGreaterThan(0)
    for (const block of blocks) {
      expect(() =>
        JSON.parse(block.replace(/```json\n|```/g, '')),
      ).not.toThrow()
    }
  })
})
