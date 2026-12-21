# Person selection

Person selection is the AI tool after Face restoration (AI tools decisions 46 to 48 in the [AI tools to-do](ai-tools-todo.md)). It works out which pixels of a pixel layer are people, hair included, with BiRefNet portrait, an MIT model by Peng Zheng and others trained on portraits, and adds that to a step's mask as an image part, people white and everything else black (decision 47). Any step can then be applied to the people alone, such as a colour grade on the skin and clothes, or with the part's mode set to Subtract to the background alone, as for a background blur; the mask tools can correct the result, and undo takes it back as one change. The layer's own pixels are never changed. The website offers it as Person selection under Add to mask in a step's mask options, and the command line offers the same thing as `pnpm images document step person-selection`.

## Using it

On the website, open a step's mask options, choose Add to mask, then Person selection. Where the mask can be made from more than one pixel layer, Picture from chooses which; where the mask already has parts, Joins the mask chooses Add, Subtract or Intersect. The Person selection button runs it, with a progress bar and Cancel. A step with no mask is given one that shows only the people. On the command line, `document step person-selection <documentId> <stepId>` takes the same `--from`, `--mode` and `--strength` as `document step remove-background`.

The model selects only people, so a dog, a car or a sign that stands out is left out, which Remove background would select. In the trial it selected everyone in a group selfie but missed faint people at the back of an old, faded family photo; the mask brush adds what it misses. The part is saved to the library once as `person-selection.png`; exports and later edits read it, so the model never runs again for them.

## How it is built

Person selection is the fourth tool on the ONNX engine, beside [Remove background](remove-background.md), [Depth map](depth-map.md) and [Sky selection](sky-selection.md), and shares all their plumbing. `OnnxMaskService` checks the request (the document is the person's own, the step exists, the picture comes from a pixel layer, and a layer's own mask is made from that layer only) and queues an `ai-mask` job in the GPU pool for the tool the request names. `AiMaskHandler` gives the layer's own pixels to `OnnxEngine`, and `MatteMasks` saves the result to the library under the tool's name (`MASK_TOOL_IMAGES`) and adds it to the mask with one `set-mask` change made as the job's owner, which reaches every open tab through the change publisher. One `OnnxEngine` serves all four tools in a worker, so each model is loaded once; jobs of different tools never share a batch.

The model is `onnx/model_fp16.onnx` from `onnx-community/BiRefNet-portrait-ONNX` at commit `dd7167f` (490 MB), pinned by SHA-256 in `src/lib/ai/onnx-models.json` with the licence file of `ZhengPeng7/BiRefNet` (decisions 6 and 46). It was chosen over BiRefNet lite, which selects whatever stands out rather than people, and MODNet, which missed people in three of six trial photos. It takes the picture exactly as BiRefNet lite does: stretched to 1024 × 1024, the only size the model accepts, laid on mid grey where it is transparent and normalised with ImageNet's mean and standard deviation, by `src/lib/ai/matte.ts`. Its output, `output_image`, is logits, turned into 0 to 1 by a sigmoid, scaled back to the layer's size bilinearly and multiplied by the layer's own opacity, so what is transparent is never part of the mask. On WebGPU, its wide `Split` nodes are narrowed by `src/lib/ai/onnx-graph.ts` before it loads, as for BiRefNet lite.

## Only on the server

Person selection runs only on the server (decision 48). BiRefNet portrait cannot run in a browser for the same reason as BiRefNet lite: ONNX Runtime Web has no WebGPU kernels for its deformable attention, so those nodes run on the CPU in WebAssembly, which runs out of its 4 GB of memory (`std::bad_alloc`). Its catalogue entry lists only the server in `runsOn`, so it is not one of `BROWSER_AI_TOOLS`: Edit > AI tools has no switch for it, the global Browser switch leaves it on the server, the server does not serve its file to browsers, and `OnnxMaskService.addMatte` refuses a selection sent from a browser with "Person selection runs only on the server."

## Security and privacy

Nothing about a picture leaves the machine: ONNX Runtime's usage reports are switched off before it loads. The model file is used only after its SHA-256 fingerprint matches the catalogue. The request names the tool, the document and the step by id, validated by schema.

## Errors

When the model cannot be loaded or fails while it runs, the person is told only that Person selection failed; what failed, ONNX Runtime's own words and the advice to check the GPU driver or set `LEMONIFY_ONNX_DEVICE=cpu` go to the server log with the job's id. A step that is not a pixel layer or is gone, a model the catalogue does not have for Person selection and a selection sent from a browser are refused with a plain reason, and nothing is changed. Cancelling stops a server job between pictures.

## Limits

It is slow and needs a lot of graphics memory. Measured 2026-12-13 on six photos: on an RTX 3080, 37 s to load, 10 to 20 s a picture and up to 9.6 GB of VRAM at its peak, more than a 10 GB card has free while another program holds some, so it ran out of memory there; on the CPU, 30 to 75 s a picture. When the card has too little free memory it runs on the CPU and says so ([decision 49](remove-background.md)). The model sees every picture at 1024 × 1024, so on a large picture the edge is soft by a few pixels. It selects the people a portrait is of, not everyone in the picture: on a crowd photo it selects the three people at the front and leaves the crowd behind them out, as the process test checks.
