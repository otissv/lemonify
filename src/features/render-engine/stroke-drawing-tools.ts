import { RenderProgram } from '@/features/render-engine/programs'
import type { TextureFormat } from '@/features/render-engine/renderer'
import type {
  Renderer,
  RendererTexture,
  TextureSize,
} from '@/features/render-engine/renderer'
import type { TexturePool } from '@/features/render-engine/texture-pool'

const SEE_THROUGH = [0, 0, 0, 0]

/** Textures a stroke node borrows from the pool while it draws, all given back when it is done. */
export class Borrowed {
  readonly #textures: RendererTexture[] = []

  constructor(private readonly pool: TexturePool) {}

  take(size: TextureSize, format: TextureFormat): RendererTexture {
    const texture = this.pool.acquire(size, format)
    this.#textures.push(texture)
    return texture
  }

  giveBack(): void {
    for (const texture of this.#textures.splice(0)) this.pool.release(texture)
  }
}

export interface StrokeTools {
  renderer: Renderer
  borrowed: Borrowed
}

export function clearDabs(dabs: RendererTexture, renderer: Renderer): void {
  renderer.runPass({
    program: RenderProgram.Fill,
    inputs: [],
    uniforms: SEE_THROUGH,
    output: dabs,
  })
}
