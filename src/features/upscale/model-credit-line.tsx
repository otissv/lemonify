import type { ModelCredit } from '@/lib/images/model-credit'

interface ModelCreditLineProps {
  credit: ModelCredit
  /** The model's display name, which names the source link for screen readers. */
  modelName: string
}

/** Credits a model to its author, with links to its licence and where it is published. */
export function ModelCreditLine({
  credit,
  modelName,
}: ModelCreditLineProps): React.JSX.Element {
  return (
    <p className="text-caption text-muted-foreground">
      By {credit.author} ·{' '}
      <a
        className="underline underline-offset-2 hover:text-foreground"
        href={credit.licenceUrl}
        target="_blank"
        rel="noreferrer noopener"
      >
        {credit.licence}
      </a>{' '}
      ·{' '}
      <a
        className="underline underline-offset-2 hover:text-foreground"
        href={credit.source}
        target="_blank"
        rel="noreferrer noopener"
        aria-label={`Source of ${modelName}`}
      >
        Source
      </a>
    </p>
  )
}
