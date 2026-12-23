import { API_GUIDE, errorCodeRows } from '@/features/api-docs/api-guide'
import type { GuideBlock, GuideSection } from '@/features/api-docs/api-guide'

const CODE_MARK = '`'
const CELL = 'border-b px-2 py-1.5 text-left align-top'

interface CodeBlockProps {
  children: string
}

export function CodeBlock({ children }: CodeBlockProps): React.JSX.Element {
  return (
    <pre
      // biome-ignore lint/a11y/noNoninteractiveTabindex: a long line is scrolled with the keyboard
      tabIndex={0}
      className="overflow-x-auto rounded-md border bg-muted/40 p-3 text-caption focus-visible:outline-2"
    >
      <code>{children}</code>
    </pre>
  )
}

type Piece = { start: number; piece: string; isCode: boolean }

/** The text between the backticks and around them, each with where it starts. */
function piecesOf(text: string): Piece[] {
  const pieces: Piece[] = []
  let start = 0
  for (const [index, piece] of text.split(CODE_MARK).entries()) {
    pieces.push({ start, piece, isCode: index % 2 === 1 })
    start += piece.length + CODE_MARK.length
  }
  return pieces
}

/** Words in which what is between backticks is code. */
export function MarkedText({ text }: { text: string }): React.JSX.Element {
  return (
    <>
      {piecesOf(text).map(({ start, piece, isCode }) =>
        isCode ? (
          <code
            key={start}
            className="rounded-sm bg-muted px-1 py-0.5 text-[0.9em]"
          >
            {piece}
          </code>
        ) : (
          piece
        ),
      )}
    </>
  )
}

function ErrorCodes(): React.JSX.Element {
  return (
    <div className="overflow-x-auto">
      <table className="w-full border-collapse text-caption">
        <thead>
          <tr>
            <th scope="col" className={CELL}>
              Status
            </th>
            <th scope="col" className={CELL}>
              Code
            </th>
            <th scope="col" className={CELL}>
              Meaning
            </th>
          </tr>
        </thead>
        <tbody>
          {errorCodeRows().map(({ code, status, meaning }) => (
            <tr key={code}>
              <td className={CELL}>{status}</td>
              <td className={CELL}>
                <code>{code}</code>
              </td>
              <td className={CELL}>{meaning}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  )
}

function Block({ block }: { block: GuideBlock }): React.JSX.Element {
  switch (block.kind) {
    case 'text':
      return (
        <p>
          <MarkedText text={block.text} />
        </p>
      )
    case 'list':
      return (
        <ul className="flex list-disc flex-col gap-1.5 pl-5">
          {block.items.map((item) => (
            <li key={item}>
              <MarkedText text={item} />
            </li>
          ))}
        </ul>
      )
    case 'code':
      return <CodeBlock>{block.code}</CodeBlock>
    case 'error-codes':
      return <ErrorCodes />
  }
}

function Section({ section }: { section: GuideSection }): React.JSX.Element {
  const { id, title, blocks } = section
  return (
    <section
      id={id}
      aria-labelledby={`${id}-title`}
      className="flex scroll-mt-6 flex-col gap-3 text-body-md leading-relaxed"
    >
      <h2 id={`${id}-title`} className="text-title-md font-medium">
        {title}
      </h2>
      {blocks.map((block) => (
        <Block key={JSON.stringify(block)} block={block} />
      ))}
    </section>
  )
}

/** How to use the API, in the words the OpenAPI document has too. */
export function ApiGuide(): React.JSX.Element {
  return (
    <>
      {API_GUIDE.map((section) => (
        <Section key={section.id} section={section} />
      ))}
    </>
  )
}
