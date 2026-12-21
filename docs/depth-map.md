# Depth map

Depth map is the fourth AI tool after Upscale, Remove background, Click to select and Object removal (AI tools decisions 21 to 24 in the [AI tools to-do](ai-tools-todo.md)). It works out how near each pixel of a pixel layer is with Depth Anything V2 Small, an Apache-2.0 depth model by Lihe Yang and others, and adds that depth to a step's mask as an image part, nearest white and farthest black (decision 23). Any step can then be applied to what is near, or with the part's mode set to Subtract to what is far, the mask tools can correct the result, and undo takes it back as one change. The layer's own pixels are never changed. The website offers it as Depth map under Add to mask in a step's mask options, and the command line offers the same thing as `pnpm images document step depth-map`.

## How it is used

On the website, open a step's mask options, choose Add to mask, then Depth map. Where the mask can be made from more than one pixel layer, Picture from chooses which; where the mask already has parts, Joins the mask chooses Add, Subtract or Intersect. The Depth map button runs it, with a progress bar and Cancel. A step with no mask is given one that shows only what is near. On the command line, `document step depth-map <documentId> <stepId>` takes the same `--from`, `--mode` and `--strength` as `document step remove-background`.

The depth is relative to the picture, not a distance in metres: the nearest pixel is white and the farthest black, and everything between is spread over the greys between them. The part is saved to the library once as `depth-map.png`; exports and later edits read it, so the model never runs again for them.

## How it is built

Depth map is the second tool on the ONNX engine, beside Remove background, and shares all its plumbing. `OnnxMaskService` checks the request (the document is the person's own, the step exists, the picture comes from a pixel layer, and a layer's own mask is made from that layer only) and queues an `ai-mask` job in the GPU pool for the tool the request names. `AiMaskHandler` gives the layer's own pixels to `OnnxEngine`, and `MatteMasks` saves the result to the library under the tool's name (`MASK_TOOL_IMAGES`) and adds it to the mask with one `set-mask` change made as the job's owner, which reaches every open tab through the change publisher. One `OnnxEngine` serves it, Remove background and [Sky selection](sky-selection.md) in a worker, so each model is loaded once; jobs of different tools never share a batch.

The model is `onnx/model_fp16.onnx` from `onnx-community/depth-anything-v2-small` at commit `4472b73` (50 MB), pinned by SHA-256 in `src/lib/ai/onnx-models.json` with the licence file of `DepthAnything/Depth-Anything-V2` (decision 6). Its catalogue entry says how it takes a picture and what its output means, and `src/lib/ai/matte.ts` does the pixel work for the server and the browser alike. The picture is scaled so its long side is 518 pixels and both sides are a multiple of 14, keeping its proportions (decision 24; `modelSize`), laid on mid grey where it is transparent and normalised with ImageNet's mean and standard deviation. The model gives one plane of relative inverse depth at that size, larger for nearer; it is stretched from its lowest value to its highest (the `normalise` activation), scaled back to the layer's size bilinearly, and multiplied by the layer's own opacity, so what is transparent is never part of the mask.

## In the browser

Edit > AI tools has a switch for Depth map beside the global one (decision 7). On Browser, the website asks the server for the layer's pixels, fetches the model from `GET /api/onnx-models/depth-anything-v2-small/model_fp16.onnx`, which serves the server's copy checked against its fingerprint, checks it again and keeps it in this browser's cache storage, and runs the same file with onnxruntime-web on WebGPU (decision 22). The catalogue entry lists both places in `runsOn`, so the server runs and serves the same file. The depth is sent back as a PNG, which the server checks for size before adding it to the mask the same way. Exports, workflows and the command line always run on the server (decision 4).

## Security and privacy

Nothing about a picture leaves the machine that runs the model: ONNX Runtime's usage reports are switched off before it loads, and the browser fetches the model from this site only. The model file is used only after its SHA-256 fingerprint matches the catalogue, on the server and in the browser alike. The request names the tool, the document and the step by id, validated by schema, and a depth sent from the browser is decoded and checked for size before anything is saved.

## Errors

When the model cannot be loaded or fails while it runs, the person is told only that Depth map failed; what failed, ONNX Runtime's own words and the advice to check the GPU driver or set `LEMONIFY_ONNX_DEVICE=cpu` go to the server log with the job's id, or to the browser's console. A step that is not a pixel layer or is gone, a depth of the wrong size and a model the catalogue does not have for Depth map are refused with a plain reason, and nothing is changed. Cancelling stops a server job between pictures; in the browser it stops before the depth is sent.

## Limits

Measured on 2026-12-11 on a 330 × 220 photo (decision 21): 19 ms and 263 MB of VRAM on the RTX 3080, 262 ms on the CPU, and 21 ms in the browser on an Intel integrated GPU after 0.75 s to load. The fp16 file's depth differs from the full-precision model's by about 1 grey level of 255 on average. The browser downloads 50 MB the first time. The model sees at most 518 pixels along the long side, so fine detail in a large photo, such as hair or thin branches, is softer in the depth than in the picture. The depth is relative, so two pictures' depths cannot be compared, and a flat picture with nothing near or far still spreads from black to white.
