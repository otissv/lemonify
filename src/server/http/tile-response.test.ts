import { describe, expect, it } from 'vitest'

import { TILE_SIZE } from '@/lib/images/tile-pyramid'

import { NotFoundError } from '../errors.ts'
import {
  pyramidInfoResponse,
  tileAddressOf,
  tileResponse,
} from './tile-response.ts'

describe('the responses of pictures kept as tiles', () => {
  it('sends the size of a picture as JSON its browser keeps, never sniffed', async () => {
    const response = pyramidInfoResponse({
      width: 40,
      height: 30,
      tileSize: TILE_SIZE,
    })

    expect(response.headers.get('content-type')).toMatch(/^application\/json/)
    expect(response.headers.get('x-content-type-options')).toBe('nosniff')
    expect(response.headers.get('cache-control')).toMatch(
      /^private,.*immutable/,
    )
    expect(await response.json()).toEqual({
      width: 40,
      height: 30,
      tileSize: TILE_SIZE,
    })
  })

  it('sends a tile as its image, with its length, kept by the browser', async () => {
    const data = Buffer.from('tile bytes')

    const response = tileResponse({ data, mediaType: 'image/webp' })

    expect(response.headers.get('content-type')).toBe('image/webp')
    expect(response.headers.get('content-length')).toBe(String(data.length))
    expect(response.headers.get('cache-control')).toMatch(
      /^private,.*immutable/,
    )
    expect(Buffer.from(await response.arrayBuffer()).equals(data)).toBe(true)
  })

  it('reads a tile from its name in the address, and answers a name that is not one as missing', () => {
    expect(tileAddressOf('1_2_3')).toEqual({ level: 1, column: 2, row: 3 })
    expect(() => tileAddressOf('1_2')).toThrow(
      new NotFoundError('That tile does not exist.'),
    )
  })
})
