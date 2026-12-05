import { z } from 'zod'

import { layerCoordinates } from '../../../src/features/painting/layer-space.ts'
import type { LayerCoordinates } from '../../../src/features/painting/layer-space.ts'
import { layerSettingsOf } from '../../../src/features/pipeline/layer.ts'
import { defineAppCommand } from '../app-command.ts'
import { imageLayer, layerImage } from './document-step-paint.ts'

export const documentStepCoordinatesCommand = defineAppCommand({
  name: 'document step coordinates',
  summary:
    "Show where an image layer sits on the canvas, to turn canvas points into the layer's own",
  synopsis: '<documentId> <stepId>',
  help: `Prints what is needed to paint at a point of the canvas on an image layer
that is moved, scaled or turned: strokes are kept in the layer's own
coordinates, which are the canvas's only while the layer is at scale 100,
unturned and not moved.

  canvas          The canvas size: {"width", "height"}.
  placement       The layer's anchor, fit, x and y offset, scale (%) and
                  rotation (degrees, clockwise).
  layerCorners    The layer's own surface (its image at scale 100, or the
                  canvas for an empty layer) as placed now: its four corners in
                  canvas coordinates, clockwise from its own top left.
  canvasCorners   The canvas's four corners in the layer's own coordinates,
                  clockwise from the canvas's top left: where to paint to reach
                  the canvas's edges, and what a stroke made now is cut to.

The layer's own coordinates of a canvas point follow from the corners: the
point's place between canvasCorners is its place between the canvas's corners.
Changes nothing.`,
  shape: {
    documentId: z.string().min(1),
    stepId: z.string().min(1),
  },
  positionals: ['documentId', 'stepId'],
  async run({
    app,
    actor,
    options,
  }): Promise<{ coordinates: LayerCoordinates }> {
    const document = await app.documents.get(actor, options.documentId)
    const layer = imageLayer(document, options.stepId)
    return {
      coordinates: layerCoordinates(
        document.pipeline.canvas,
        layerImage(document, layer),
        layerSettingsOf(layer),
      ),
    }
  },
})
