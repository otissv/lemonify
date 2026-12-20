import { render, screen } from '@testing-library/react'
import { describe, expect, it } from 'vitest'

import { CreditsList } from '@/features/credits/credits-dialog'

const CREDITS = [
  {
    name: '4xNomos8kSC',
    description: 'Nomos 8k SC',
    author: 'Helaman',
    licence: 'CC BY 4.0',
    licenceUrl: 'https://creativecommons.org/licenses/by/4.0/',
    source: 'https://openmodeldb.info/models/4x-Nomos8kSC',
  },
]

describe('CreditsList', () => {
  it('names each model, its authors, a link to it and its licence', () => {
    render(<CreditsList credits={CREDITS} />)
    const item = screen.getByRole('listitem')
    expect(item).toHaveTextContent('Nomos 8k SC')
    expect(item).toHaveTextContent('Helaman')
    expect(screen.getByRole('link', { name: 'Nomos 8k SC' })).toHaveAttribute(
      'href',
      'https://openmodeldb.info/models/4x-Nomos8kSC',
    )
    expect(screen.getByRole('link', { name: 'CC BY 4.0' })).toHaveAttribute(
      'href',
      'https://creativecommons.org/licenses/by/4.0/',
    )
  })

  it('says what was changed of a work that is not used as published', () => {
    const changed = CREDITS.map((credit) => ({
      ...credit,
      changes: 'Renamed.',
    }))
    render(<CreditsList credits={changed} />)

    expect(screen.getByRole('listitem')).toHaveTextContent('Changed: Renamed.')
  })

  it('says so when no model needs credit', () => {
    render(<CreditsList credits={[]} />)
    expect(screen.getByText(/Nothing needs credit/)).toBeInTheDocument()
  })
})
