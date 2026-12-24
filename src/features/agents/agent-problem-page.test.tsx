import { render, screen } from '@testing-library/react'
import { describe, expect, it } from 'vitest'

import { AgentProblemPage } from '@/features/agents/agent-problem-page'

describe('AgentProblemPage', () => {
  it.each([
    ['invalid_client', /could not find out who the app is/],
    ['invalid_redirect', /does not publish as its own/],
    ['<b>send money</b>', /not a request Lemonify can answer/],
    [undefined, /not a request Lemonify can answer/],
  ])('explains %s in its own words', (error, words) => {
    render(<AgentProblemPage error={error} />)
    expect(screen.getByText(words)).toBeInTheDocument()
    expect(screen.queryByText(/send money/)).not.toBeInTheDocument()
    expect(screen.getByText(/nothing of yours/)).toBeInTheDocument()
  })
})
