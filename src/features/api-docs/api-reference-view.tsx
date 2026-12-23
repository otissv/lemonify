import { useQuery } from '@tanstack/react-query'
import { useCallback, useState } from 'react'

import { apiReferenceQuery } from '@/features/api-docs/api-document-query'
import { CodeBlock } from '@/features/api-docs/api-guide-view'
import { Audience } from '@/features/api-docs/api-reference'
import type {
  ApiReference,
  EndpointGroup,
  ShownEndpoint,
  ShownInput,
  ShownShape,
} from '@/features/api-docs/api-reference'
import { errorMessage } from '@/lib/error-message'

const LOAD_FAILED = 'The endpoints could not be loaded.'
const CELL = 'border-b px-2 py-1.5 text-left align-top'
const LINK =
  'underline underline-offset-2 hover:text-foreground focus-visible:outline-2'

const AUDIENCES: Readonly<Record<Audience, string>> = {
  [Audience.Anyone]: 'Anyone, signed in or not.',
  [Audience.AnyKey]: 'Any key, read only too.',
  [Audience.FullKey]: 'A key with full access.',
  [Audience.PersonOnly]: 'Only you, signed in on the website. No key.',
}

/** The id of a subject's part of the page. */
export function groupId(tag: string): string {
  return `endpoints-${tag.toLowerCase().replaceAll(' ', '-')}`
}

function shapeId(name: string): string {
  return `shape-${name}`
}

function Shape({ shape }: { shape: ShownShape }): React.JSX.Element {
  return (
    <div className="flex flex-col gap-1.5">
      <CodeBlock>{shape.text}</CodeBlock>
      {shape.shapes.length > 0 && (
        <p className="text-caption text-muted-foreground">
          See{' '}
          {shape.shapes.map((name, index) => (
            <span key={name}>
              {index > 0 && ', '}
              <a className={LINK} href={`#${shapeId(name)}`}>
                {name}
              </a>
            </span>
          ))}
          .
        </p>
      )}
    </div>
  )
}

interface FoldProps {
  id: string
  summary: React.ReactNode
  children: React.ReactNode
}

/** A part that is made only once it is opened, since there are many and most stay closed. */
function Fold({ id, summary, children }: FoldProps): React.JSX.Element {
  const [opened, setOpened] = useState(false)
  const handleToggle = useCallback(
    (event: React.ToggleEvent<HTMLDetailsElement>): void => {
      if (event.currentTarget.open) setOpened(true)
    },
    [],
  )
  return (
    <details id={id} className="scroll-mt-6 border-b" onToggle={handleToggle}>
      <summary className="cursor-pointer py-2 text-body-md focus-visible:outline-2">
        {summary}
      </summary>
      {opened && (
        <div className="flex flex-col gap-4 pt-1 pb-4">{children}</div>
      )}
    </details>
  )
}

interface PartProps {
  title: string
  children: React.ReactNode
}

function Part({ title, children }: PartProps): React.JSX.Element {
  return (
    <div className="flex flex-col gap-1.5">
      <h4 className="text-caption font-medium">{title}</h4>
      {children}
    </div>
  )
}

function Inputs({
  inputs,
}: {
  inputs: ReadonlyArray<ShownInput>
}): React.JSX.Element {
  return (
    <div className="overflow-x-auto">
      <table className="w-full border-collapse text-caption">
        <thead>
          <tr>
            <th scope="col" className={CELL}>
              Name
            </th>
            <th scope="col" className={CELL}>
              In
            </th>
            <th scope="col" className={CELL}>
              Type
            </th>
            <th scope="col" className={CELL}>
              Notes
            </th>
          </tr>
        </thead>
        <tbody>
          {inputs.map(({ name, place, required, type, note }) => (
            <tr key={`${place}-${name}`}>
              <td className={CELL}>
                <code>{name}</code>
                {required && ' (required)'}
              </td>
              <td className={CELL}>{place}</td>
              <td className={CELL}>
                <code>{type}</code>
              </td>
              <td className={CELL}>{note}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  )
}

function Endpoint({
  endpoint,
}: {
  endpoint: ShownEndpoint
}): React.JSX.Element {
  const { inputs, body, answers, errors, description } = endpoint
  return (
    <Fold
      id={endpoint.id}
      summary={
        <>
          <code className="font-medium">
            {endpoint.method} {endpoint.path}
          </code>{' '}
          <span className="text-muted-foreground">{endpoint.summary}</span>
        </>
      }
    >
      {description !== undefined && (
        <p className="text-body-md">{description}</p>
      )}
      <Part title="Who may use it">
        <p className="text-caption">{AUDIENCES[endpoint.audience]}</p>
      </Part>
      {inputs.length > 0 && (
        <Part title="Address and headers">
          <Inputs inputs={inputs} />
        </Part>
      )}
      {body !== undefined && (
        <Part title="Body">
          <Shape shape={body} />
        </Part>
      )}
      {answers.map(({ status, shape }) => (
        <Part key={status} title={`Answer, ${status}`}>
          {shape === undefined ? (
            <p className="text-caption">Nothing.</p>
          ) : (
            <Shape shape={shape} />
          )}
        </Part>
      ))}
      <Part title="Refusals">
        <ul className="flex flex-col gap-1 text-caption">
          {errors.map(({ status, codes }) => (
            <li key={status}>
              {status}: <code>{codes.join(', ')}</code>
            </li>
          ))}
        </ul>
      </Part>
    </Fold>
  )
}

function Group({ group }: { group: EndpointGroup }): React.JSX.Element {
  const id = groupId(group.tag)
  return (
    <section
      id={id}
      aria-labelledby={`${id}-title`}
      className="flex scroll-mt-6 flex-col gap-1"
    >
      <h3 id={`${id}-title`} className="text-title-sm font-medium">
        {group.tag}
      </h3>
      {group.endpoints.map((endpoint) => (
        <Endpoint key={endpoint.id} endpoint={endpoint} />
      ))}
    </section>
  )
}

function Shapes({ shapes }: Pick<ApiReference, 'shapes'>): React.JSX.Element {
  return (
    <section
      id="shapes"
      aria-labelledby="shapes-title"
      className="flex scroll-mt-6 flex-col gap-1"
    >
      <h3 id="shapes-title" className="text-title-sm font-medium">
        Shapes
      </h3>
      {shapes.map((shape) => (
        <Fold
          key={shape.name}
          id={shapeId(shape.name)}
          summary={<code>{shape.name}</code>}
        >
          <Shape shape={shape} />
        </Fold>
      ))}
    </section>
  )
}

/** Every endpoint, from the API's own OpenAPI document. */
export function ApiEndpoints(): React.JSX.Element {
  const { data, isError, error } = useQuery(apiReferenceQuery)
  return (
    <section
      id="endpoints"
      aria-labelledby="endpoints-title"
      className="flex scroll-mt-6 flex-col gap-6"
    >
      <h2 id="endpoints-title" className="text-title-md font-medium">
        Endpoints
      </h2>
      {isError && (
        <p role="alert" className="text-body-md text-destructive">
          {errorMessage(error, LOAD_FAILED)}
        </p>
      )}
      {data === undefined && !isError && (
        <p role="status" className="text-body-md text-muted-foreground">
          Loading the endpoints…
        </p>
      )}
      {data?.groups.map((group) => (
        <Group key={group.tag} group={group} />
      ))}
      {data !== undefined && <Shapes shapes={data.shapes} />}
    </section>
  )
}
