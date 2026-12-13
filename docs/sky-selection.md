# Sky selection

Sky selection is the sixth AI tool after Upscale, Remove background, Click to select, Object removal, Depth map and Portrait focus (AI tools decisions 31 to 34 in the [AI tools to-do](ai-tools-todo.md)). It works out which pixels of a pixel layer are sky with Sky-Segmentation, an MIT model by xiongzhu666 built on U²-Net, and adds that to a step's mask as an image part, sky white and everything else black (decision 33). Any step can then be applied to the sky alone, such as a new sky from a pixel layer above or a colour grade, or with the part's mode set to Subtract to the land alone; the mask tools can correct the result, and undo takes it back as one change. The layer's own pixels are never changed. The website offers it as Sky selection under Add to mask in a step's mask options, and the command line offers the same thing as `pnpm images document step sky-selection`.

## Using it

On the website, open a step's mask options, choose Add to mask, then Sky selection. Where the mask can be made from more than one pixel layer, Picture from chooses which; where the mask already has parts, Joins the mask chooses Add, Subtract or Intersect. The Sky selection button runs it, with a progress bar and Cancel. A step with no mask is given one that shows only the sky. On the command line, `document step sky-selection <documentId> <stepId>` takes the same `--from`, `--mode` and `--strength` as `document step remove-background`.

Clouds count as sky, so a new sky replaces them too. Thin things in front of the sky, such as cables, masts and branches, are kept out of it at the model's resolution; very thin lines in a large picture may come out softer than the picture, and the mask brush corrects them. The part is saved to the library once as `sky-selection.png`; exports and later edits read it, so the model never runs again for them.

## How it is built

Sky selection is the third tool on the ONNX engine, beside Remove background and [Depth map](depth-map.md), and shares all their plumbing. `OnnxMaskService` checks the request (the document is the person's own, the step exists, the picture comes from a pixel layer, and a layer's own mask is made from that layer only) and queues an `ai-mask` job in the GPU pool for the tool the request names. `AiMaskHandler` gives the layer's own pixels to `OnnxEngine`, and `MatteMasks` saves the result to the library under the tool's name (`MASK_TOOL_IMAGES`) and adds it to the mask with one `set-mask` change made as the job's owner, which reaches every open tab through the change publisher. One `OnnxEngine` serves all three tools and [Person selection](person-selection.md) in a worker, so each model is loaded once; jobs of different tools never share a batch.

The model is `skyseg.onnx` from `JianyuanWang/skyseg` at commit `3ba8c6d` (168 MB), a copy of the model published by `xiongzhu666/Sky-Segmentation-and-Post-processing`, pinned by SHA-256 in `src/lib/ai/onnx-models.json` with that project's MIT licence file (decisions 6 and 31). It was chosen over CLIPSeg, whose 352 × 352 masks lost bridge cables and castle spires in the trial. Its catalogue entry says how it takes a picture and what its output means, and `src/lib/ai/matte.ts` does the pixel work for the server and the browser alike. The picture is stretched to 320 × 320 as the original project runs it (decision 34), laid on mid grey where it is transparent and normalised with ImageNet's mean and standard deviation. The model gives seven planes; the first, `1959`, is its final fused output, already between 0 and 1 and larger for sky (the `none` activation). It is scaled back to the layer's size bilinearly and multiplied by the layer's own opacity, so what is transparent is never part of the mask.

## In the browser

Edit > AI tools has a switch for Sky selection beside the global one (decision 7). On Browser, the website asks the server for the layer's pixels, fetches the model from `GET /api/onnx-models/sky-segmentation/skyseg.onnx`, which serves the server's copy checked against its fingerprint, checks it again and keeps it in this browser's cache storage, and runs the same file with onnxruntime-web on WebGPU (decision 32). The sky is sent back as a PNG, which the server checks for size before adding it to the mask the same way. Exports, workflows and the command line always run on the server (decision 4).

## Security and privacy

Nothing about a picture leaves the machine that runs the model: ONNX Runtime's usage reports are switched off before it loads, and the browser fetches the model from this site only. The model file is used only after its SHA-256 fingerprint matches the catalogue, on the server and in the browser alike. The request names the tool, the document and the step by id, validated by schema, and a sky sent from the browser is decoded and checked for size before anything is saved.

## Errors

When the model cannot be loaded or fails while it runs, the person is told only that Sky selection failed; what failed, ONNX Runtime's own words and the advice to check the GPU driver or set `LEMONIFY_ONNX_DEVICE=cpu` go to the server log with the job's id, or to the browser's console. A step that is not a pixel layer or is gone, a sky of the wrong size and a model the catalogue does not have for Sky selection are refused with a plain reason, and nothing is changed. Cancelling stops a server job between pictures; in the browser it stops before the sky is sent.

## Limits

The model sees every picture at 320 × 320, so the edge between sky and land is only as fine as that grid scaled back up; on a large picture it is soft by a few pixels, which suits a new sky blended in but may need the mask brush where a hard edge matters. Measured 2026-12-12 on two 1024 px photos: 0.58 s to load and about 40 ms a picture on an RTX 3080, 0.31 s and 170 to 230 ms on the CPU.
