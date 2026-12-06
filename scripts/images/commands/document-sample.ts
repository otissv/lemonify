import { z } from 'zod'

import { defineAppCommand } from '../app-command.ts'
import { withWorkers } from '../job-workers.ts'
import { parsePoint, sampleDocument } from '../sample-document.ts'

export const documentSampleCommand = defineAppCommand({
  name: 'document sample',
  summary: 'Show the colour the canvas shows at a point',
  synopsis: '<id> --at <x,y>',
  help: `Prints the colour the editor's canvas shows at a point, as the eyedropper
takes it: the whole document as shown (every layer, blend and step), read from
the same preview, so the eyedropper and this give the same colour for the same
point. Use it to match a colour already in the picture, or to check what a
stroke left.

  at        The point, as given.
  canvas    The canvas size: {"width", "height"}.
  colour    The colour shown there as #rrggbb, opaque, or null where the
            picture is transparent.
  pending   AI steps still waiting for a result; the picture shows the
            pipeline only up to the first of them.
  problems  Steps left out of the picture, with why.

Options:
  --at <x,y>   The point in canvas pixels, from the top left corner: x from 0
               up to the canvas width, y from 0 up to its height. A point off
               the canvas is refused. Fractions are fine; the pixel it falls
               in is read.

Changes nothing.`,
  shape: {
    id: z.string().min(1),
    at: z.string().min(1).transform(parsePoint),
  },
  positionals: ['id'],
  flags: { at: { type: 'string' } },
  run: ({ app, actor, options }) =>
    withWorkers(app, async () => ({
      sample: await sampleDocument(app, actor, options.id, options.at),
    })),
})
