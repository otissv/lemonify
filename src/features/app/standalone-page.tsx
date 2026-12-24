import type { ReactNode } from 'react'

interface StandalonePageProps {
  children: ReactNode
}

/** A page of its own, outside the app: one narrow column in the middle. */
export function StandalonePage({
  children,
}: StandalonePageProps): React.JSX.Element {
  return (
    <main className="flex min-h-svh items-center justify-center p-4">
      <div className="flex w-full max-w-sm flex-col gap-4">{children}</div>
    </main>
  )
}

export function StandaloneTitle({
  children,
}: StandalonePageProps): React.JSX.Element {
  return <h1 className="text-heading-md break-words">{children}</h1>
}
