import { createContext, useEffect, useMemo, useState } from 'react'

import { LutTileClient } from '@/features/luts/lut-tile-client'
import { startLutTileWorker } from '@/features/luts/lut-tile-worker-start'
import { errorMessage } from '@/lib/error-message'

/** The picture the LUT tiles below are shown on, and the worker that shows it. A new one means the tiles draw again. */
export interface LutTileSource {
  client: LutTileClient
  /** Where the picture is read. */
  sample: string
}

export const LutTileSourceContext = createContext<LutTileSource | undefined>(
  undefined,
)

const NOT_READ = 'The picture to preview the LUTs on could not be read.'

/**
 * The worker that shows LUTs on the picture at `sample`, started with the
 * page and stopped with it. The source is given once the worker has been told
 * the picture, so a tile never asks for a LUT before the picture it is shown
 * on; `error` says why the picture could not be read.
 */
export function useLutTileSource(sample: string): {
  source: LutTileSource | undefined
  error: string | null
} {
  const [client, setClient] = useState<LutTileClient>()
  const [told, setTold] = useState<string>()
  const [error, setError] = useState<string | null>(null)

  useEffect(() => {
    const started = new LutTileClient(startLutTileWorker)
    setClient(started)
    return () => {
      started.destroy()
      setClient(undefined)
      setTold(undefined)
    }
  }, [])

  useEffect(() => {
    if (client === undefined) return
    let current = true
    setError(null)
    client.setSample(sample).catch((caught: unknown) => {
      if (current) setError(errorMessage(caught, NOT_READ))
    })
    setTold(sample)
    return () => {
      current = false
    }
  }, [client, sample])

  const source = useMemo(
    () =>
      client === undefined || told === undefined
        ? undefined
        : { client, sample: told },
    [client, told],
  )
  return { source, error }
}
