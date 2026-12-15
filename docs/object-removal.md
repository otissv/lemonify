# Object removal

Object removal is the third AI tool after Upscale and Click to select (AI tools decisions 16 to 20 in the [AI tools to-do](ai-tools-todo.md)). It fills a painted area of a pixel layer with what was likely behind it, with LaMa, an Apache-2.0 inpainting model from Samsung Research, pinned as `Carve/LaMa-ONNX` `lama_fp32.onnx` at commit `c3c0c9e`. The fill is added as a new pixel layer named "Object removal" just above the layer, placed exactly as the layer is and transparent outside the area, so the layer's own pixels never change, hiding or deleting the new layer brings back what was there, and undo takes it back as one change (decision 19). The website offers it as the Object removal tool in the layer tools, and the command line offers the same thing as `pnpm images document step remove-object`.

## How it is used

On the website, Object removal is a layer tool for pixel layers. With it picked, dragging on the canvas paints what to remove with the area brush it shares with [generative fill](generative-fill.md), which a ring under the pointer shows at its size; what is painted is tinted red over the picture. Tool options holds the brush's size, Undo, which takes back the last stroke, Clear, and Apply, which fills the area and clears the painting once the new layer is added (decision 18). Painting on another layer starts the area again. While Apply runs, a progress bar shows how far it has got, with Cancel.

On the command line, `document step remove-object <documentId> <layerId>` takes the area as rectangles (`--rect left,top,width,height`, more than once), as a greyscale PNG the size of the layer's own pixels that is white where to fill (`--area`), or both, in the layer's own pixels (decision 18).

## How it is built

The area is kept in the pixel layer's own coordinates, as the brush strokes of painting are. `ObjectAreaSchema` (`src/features/ai/object-area.ts`) describes it as strokes, each a radius and the points it went through, and rectangles; `rasterArea` turns it into greys of the layer's own pixels, full inside, softened over the brush's last pixel, the same in the browser and on the server.

`ObjectRemovalService` checks the request (the document is the person's own, the step is a pixel layer whose pixels are known, a mask image is the size of the layer's pixels, and the area covers some of the layer), rasterises the area, merges the mask image, crops the result to its bounds and queues an `ai-layer` job in the GPU pool, carrying the area as a small PNG. `AiLayerHandler` gives the layer's pixels to `InpaintEngine`, which takes one square crop around the area, twice its larger side and at least 128 pixels, centred on it and kept on the picture, scales it to the model's 512 × 512 square, zeroes the area in the image, runs the model, scales the result back and keeps it only where the area is, with the area's greys as its alpha (decision 20; `src/lib/ai/inpaint.ts`). `LayerFills` then saves the fill to the library once, as `object-removal.png` the size of the layer's surface, and adds the new pixel layer above the source with one `add-step` change made as the job's owner, copying the source's placement, scale, rotation and anchor so the fill lands exactly over it. A change made to the document meanwhile is retried. The change reaches every open tab through the change publisher. Exports never run the model again.

The brush lives in a store about the screen only (`src/store/painted-area-store.ts`), shared by the options and overlays of Object removal and generative fill, and is never saved.

## In the browser

Edit > AI tools has a switch for Object removal beside the global one (decision 7). On Browser, the website asks the server once for the layer's pixels and where they start, fetches `lama_fp32.onnx` from `GET /api/onnx-models/lama/lama_fp32.onnx`, which serves the server's copy checked against its fingerprint, checks it again and keeps it in this browser's cache storage, and runs the same model with onnxruntime-web on WebGPU, with the same crop code as the server (decision 17). The fill is sent back as a PNG of the crop, which the server checks for size before saving it and adding the layer the same way. Exports, workflows and the command line always run on the server (decision 4).

## Security and privacy

Nothing about a picture leaves the machine that runs the model: ONNX Runtime's usage reports are switched off before it loads, and the browser fetches the model from this site only. The model file is used only after its SHA-256 fingerprint matches the catalogue, on the server and in the browser alike, and it is kept with its licence file, also pinned by fingerprint. The area is validated by schema (finite coordinates, a radius of at most 1000 pixels, at most 500 strokes and 500 rectangles, at most 20,000 points a stroke), and everything else is checked in the core: the document's owner, the layer's kind, the mask image's size and decoding, and a fill sent from the browser, which is decoded and checked against its crop before anything is saved.

## Errors

When the model cannot be loaded or fails while it runs, the person is told only that Object removal failed; what failed and ONNX Runtime's own words go to the server log with the job's id, or to the browser's console. An area that covers nothing ("Paint over what to remove."), a step that is not a pixel layer or is gone, a document that is not the person's own, a mask image of the wrong size, a fill of the wrong size and a model the catalogue does not have are refused with a plain reason, and nothing is changed. A layer deleted while the job runs makes the job fail without adding anything. Cancelling Apply stops the job.

## Limits

Measured on 2026-12-11: on the RTX 3080 the model used 862 MB of VRAM and filled a crop in about 212 ms; on the CPU it takes about 1.7 s. In Playwright's WebGPU browser on an Intel integrated GPU a crop took about 205 ms, with output identical to the CPU's. The browser downloads 208 MB the first time. The model always works at 512 × 512, so a large area comes out softer than a small one; one crop is taken however far apart the painted strokes are.
