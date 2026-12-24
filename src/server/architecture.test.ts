// @vitest-environment node
import { readFileSync, readdirSync } from 'node:fs'
import path from 'node:path'

import ts from 'typescript'
import { describe, expect, it } from 'vitest'

const SERVER = path.resolve('src', 'server')

/** Where the database may be reached: the DAOs, and startup, migrations, sign-in and the tests' own databases. */
const DATABASE_PLACES = [
  'dao/postgres/',
  'database/',
  'compose/',
  'auth/',
  'testing/',
  'composition.ts',
  'worker/worker.ts',
]

function filesIn(folder: string): string[] {
  return readdirSync(path.join(SERVER, folder), {
    recursive: true,
    encoding: 'utf8',
  })
    .filter((file) => file.endsWith('.ts') && !file.endsWith('.test.ts'))
    .map((file) => path.posix.join(folder, file.split(path.sep).join('/')))
}

function parse(file: string): ts.SourceFile {
  return ts.createSourceFile(
    file,
    readFileSync(path.join(SERVER, file), 'utf8'),
    ts.ScriptTarget.Latest,
    true,
  )
}

function nodesIn<T extends ts.Node>(
  root: ts.Node,
  is: (node: ts.Node) => node is T,
): T[] {
  const found: T[] = []
  const visit = (node: ts.Node): void => {
    if (is(node)) found.push(node)
    ts.forEachChild(node, visit)
  }
  visit(root)
  return found
}

/** What each import names, with whether it is only for types. */
function importsOf(
  source: ts.SourceFile,
): Array<{ from: string; names: string[]; typeOnly: boolean }> {
  const imports: Array<{ from: string; names: string[]; typeOnly: boolean }> =
    []
  for (const node of nodesIn(source, ts.isImportDeclaration)) {
    if (!ts.isStringLiteral(node.moduleSpecifier)) continue
    const bindings = node.importClause?.namedBindings
    const names =
      bindings !== undefined && ts.isNamedImports(bindings)
        ? bindings.elements.map((element) => element.name.text)
        : []
    imports.push({
      from: node.moduleSpecifier.text,
      names,
      typeOnly: node.importClause?.phaseModifier === ts.SyntaxKind.TypeKeyword,
    })
  }
  return imports
}

/** The calls in `root` whose text starts with `start`, such as `handlers.`. */
function callsTo(root: ts.Node, start: string): string[] {
  return nodesIn(root, ts.isCallExpression)
    .map((call) => call.expression.getText())
    .filter((text) => text.startsWith(start))
}

/** The circles in a graph, each written as the path round it. */
function circlesIn(graph: ReadonlyMap<string, ReadonlySet<string>>): string[] {
  const circles: string[] = []
  const done = new Set<string>()
  const walk = (node: string, trail: string[]): void => {
    const start = trail.indexOf(node)
    if (start !== -1) {
      circles.push([...trail.slice(start), node].join(' > '))
      return
    }
    if (done.has(node)) return
    for (const next of graph.get(node) ?? []) walk(next, [...trail, node])
    done.add(node)
  }
  for (const node of graph.keys()) walk(node, [])
  return circles
}

function classesIn(source: ts.SourceFile): ts.ClassDeclaration[] {
  return nodesIn(source, ts.isClassDeclaration)
}

/** Which services each service calls, by the classes and interfaces its file takes from another's. An interface counts as every class that implements it. */
function serviceCalls(): Map<string, Set<string>> {
  const sources = filesIn('services').map(parse)
  const homes = new Map<string, string>()
  const makers = new Map<string, string[]>()
  for (const source of sources) {
    for (const declared of classesIn(source)) {
      const name = declared.name?.text
      if (name === undefined) continue
      homes.set(name, name)
      for (const clause of declared.heritageClauses ?? []) {
        for (const { expression } of clause.types) {
          const base = expression.getText()
          makers.set(base, [...(makers.get(base) ?? []), name])
        }
      }
    }
  }
  const calls = new Map<string, Set<string>>()
  for (const source of sources) {
    for (const declared of classesIn(source)) {
      const own = declared.name?.text
      if (own === undefined) continue
      const heritage = new Set(makers.keys())
      const called = new Set<string>()
      const types = nodesIn(source, ts.isTypeReferenceNode).map((node) =>
        node.typeName.getText(),
      )
      for (const type of types) {
        if (type !== own && homes.has(type)) called.add(type)
        if (!heritage.has(type)) continue
        for (const maker of makers.get(type) ?? []) {
          if (maker !== own) called.add(maker)
        }
      }
      calls.set(own, called)
    }
  }
  return calls
}

describe('the four layers', () => {
  it('has every endpoint call one method of one handler, and nothing else', () => {
    const source = parse('api/api-router.ts')
    const endpoints = nodesIn(source, ts.isCallExpression).filter(
      ({ expression }) =>
        ts.isPropertyAccessExpression(expression) &&
        expression.name.text === 'handler',
    )
    expect(endpoints.length).toBeGreaterThan(0)
    for (const endpoint of endpoints) {
      const [work] = endpoint.arguments
      const calls = work === undefined ? [] : nodesIn(work, ts.isCallExpression)
      expect(
        calls.map((call) => call.expression.getText()),
        endpoint.getText(),
      ).toEqual([expect.stringMatching(/^handlers\.\w+\.\w+$/)])
    }
  })

  it('keeps services and DAOs out of the API layer, but for the check every request shares', () => {
    const offenders: string[] = []
    for (const file of filesIn('api')) {
      for (const { from, names, typeOnly } of importsOf(parse(file))) {
        if (!/\/(services|dao)\//.test(from)) continue
        if (typeOnly && names.join() === 'IdempotencyService') continue
        offenders.push(`${file}: ${from}`)
      }
    }
    expect(offenders).toEqual([])
  })

  it('has the MCP tools reach the services through their handlers only', () => {
    const files = filesIn('mcp')
    expect(files.length).toBeGreaterThan(0)
    for (const file of files) {
      const reached = importsOf(parse(file)).filter(
        ({ from, names, typeOnly }) =>
          !typeOnly &&
          (from.includes('/dao/') ||
            names.some((name) => name.endsWith('Service'))),
      )
      expect(reached, file).toEqual([])
    }
  })

  it('has every handler hold one service and each of its methods call it once', () => {
    const files = filesIn('handlers').filter((file) =>
      file.endsWith('-handler.ts'),
    )
    expect(files.length).toBeGreaterThan(0)
    for (const file of files) {
      const source = parse(file)
      expect(
        importsOf(source).filter(({ from }) => /\/dao\//.test(from)),
        file,
      ).toEqual([])
      const declared = classesIn(source)
      expect(declared, file).toHaveLength(1)
      for (const { members } of declared) {
        const fields = members.filter(ts.isPropertyDeclaration)
        expect(fields, file).toHaveLength(1)
        const service = `this.${fields[0]?.name.getText()}.`
        for (const method of members.filter(ts.isMethodDeclaration)) {
          const where = `${file} ${method.name.getText()}`
          expect(callsTo(method, service), where).toHaveLength(1)
        }
      }
    }
  })

  it('has only the DAOs reach the database, with startup, migrations and sign-in', () => {
    const offenders: string[] = []
    for (const file of filesIn('.')) {
      if (DATABASE_PLACES.some((place) => file.startsWith(place))) continue
      const source = parse(file)
      const reaches =
        importsOf(source).some(
          ({ from }) => from === 'knex' || from === 'pg',
        ) ||
        nodesIn(source, ts.isCallExpression).some(({ expression }) =>
          /(^|[.#])database$/.test(expression.getText()),
        )
      if (reaches) offenders.push(file)
    }
    expect(offenders).toEqual([])
  })

  it('has no services that call each other in a circle', () => {
    const calls = serviceCalls()
    expect(calls.get('CreateFromService')).toContain('DocumentService')
    expect(circlesIn(calls)).toEqual([])
  })

  it('knows a circle when there is one', () => {
    const graph = new Map([
      ['A', new Set(['B'])],
      ['B', new Set(['C'])],
      ['C', new Set(['A'])],
    ])
    expect(circlesIn(graph)).toEqual(['A > B > C > A'])
  })
})
