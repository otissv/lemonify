# Remove background

Remove background is the first AI tool after Upscale (AI tools decisions 1 to 10 in the [AI tools to-do](ai-tools-todo.md)). It works out which pixels of a pixel layer are its subject with BiRefNet lite, an MIT-licensed matting model, and adds that matte to a step's mask as an image part. The layer's own pixels are never changed, so the result can be corrected with every mask tool, switched off, or deleted, and undo takes it back as one change. The website offers it in a step's mask options, and on a pixel layer with no mask yet, where it gives the layer a mask that shows only the subject; the command line offers the same thing as `pnpm images document step remove-background`.

## How it is built

The rules live in the core. `RemoveBackgroundService` checks the request (the document is the person's own, the step exists, the picture comes from a pixel layer, and a layer's own mask that follows it is made from that layer only) and queues an `ai-mask` job in the GPU pool. The GPU worker's `AiMaskHandler` reads the layer's own pixels, gives them to the tool's engine, and hands the matte to `MatteMasks`, which saves it to the library through `MaskPartPlacer` (shared with Color Range, so a matte is laid out exactly as a Color Range part is: in the layer for its own mask, over the canvas otherwise) and adds the part to the step's mask with a `set-mask` change made as the job's owner. That change goes through `DocumentService`, so it is undoable and reaches every open tab through the change publisher, whichever process made it. If the document changes between reading it and saving the mask, the change is made again on the new revision, up to three times.

The engine is `OnnxEngine`, behind the same `AiEngine` interface as Upscayl, on ONNX Runtime for Node with its WebGPU backend (Dawn over Vulkan, decision 2). Each tool names its engine in the AI tool registry (decision 3), so Upscale keeps its ncnn engine beside it. A model is downloaded the first time it is used from a fixed address in `src/lib/ai/onnx-models.json`, checked against its SHA-256 fingerprint, and kept in `.tools/onnx-models` with its licence file (decision 6); it is loaded once per worker process and released when the process shuts down. The picture work around the model (resizing to the model's 1024 × 1024 input, normalising, and turning its output into greys of the layer's size, times the layer's own opacity so what is transparent is never selected) is in `src/lib/ai/matte.ts`, shared with the browser, so both give the same matte.

## In the browser

Edit > AI tools has a global switch, Server or Browser, and a switch per tool that overrides it (decision 7). They are kept in this browser, and Server is the default, so nothing is downloaded to the browser until Browser is chosen. Browser is greyed out, with the reason, where WebGPU is missing. On Browser, the website asks the server for the layer's pixels, runs the same model with onnxruntime-web on WebGPU, and sends the matte back; the server checks that it is the size of the layer's pixels and adds it to the mask the same way. The model is downloaded from the same pinned address, checked against the same fingerprint, and kept in the browser's cache storage; a kept copy that no longer matches is thrown away and downloaded again. Exports, workflows and the command line always run on the server (decision 4).

## Security and privacy

Nothing about a picture leaves the machine that runs the model. ONNX Runtime for Node reports usage to Microsoft unless told not to, so `OnnxEngine` sets `ORT_DISABLE_TELEMETRY` before it loads. Model files are only used after their fingerprint matches the catalogue, on the server and in the browser alike, so a changed or corrupted download is refused with a plain message. Mattes sent from the browser are decoded and checked for size before anything is saved, and the request names the step by id, so the server decides where the matte goes.

## Errors

When the model cannot be loaded or fails while it runs, the person is told only that Remove background failed. What failed, ONNX Runtime's own words and the advice to check the GPU driver or set `LEMONIFY_ONNX_DEVICE=cpu` go to the server log with the job's id. A layer with no image or painting, a step that is gone by the time the job runs, a matte of the wrong size and a model the catalogue does not have are refused with a plain reason, and nothing is changed. Cancelling stops a server job between pictures; in the browser it stops before the matte is sent.

## Limits

BiRefNet lite needs 1 to 2 GB of VRAM (decision 1); this is to be measured on the RTX 3080. On the CPU it takes about 25 s per picture. The browser downloads 115 MB the first time.
