import type {
  SharpFill,
  SharpLayer,
  SharpPicture,
  SharpPixels,
  SharpReference,
  SharpRender,
} from '@/features/render-engine/testing/sharp-picture'

/** The commands vitest.config.ts gives the browser tests, run in Node with Sharp. */
declare module 'vitest/browser' {
  interface BrowserCommands {
    sharpPicture: (name: SharpPicture) => Promise<SharpReference>
    sharpFill: (fill: SharpFill) => Promise<SharpPixels>
    sharpLayer: (layer: SharpLayer) => Promise<SharpPixels>
    sharpRender: (render: SharpRender) => Promise<SharpPixels>
  }
}
