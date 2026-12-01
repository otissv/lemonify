# Browser preview to-do

A list of what needs doing, in build order, not a plan. Today every picture the canvas shows is rendered by Sharp on the server: after each change the browser waits for the change to be saved, queues a preview job, waits for a worker to render the whole document again and asks every 500 ms whether it is done, so painting shows a rough line that jumps to the real stroke a second later, and a slow network makes every change slow. This moves the canvas's pictures into the browser, as optimistic updates: two browser engines, **WebGPU** as the main one and **WebGL 2** as the fallback, render the pipeline as it is shown, the moment it changes. Sharp is not replaced. The server keeps the export, the CLI, workflow runs, AI and the steps the browser cannot do, and only renders for the canvas what the browser cannot. This comes before section 4 of the [painting to-do](painting-todo.md) and before the [masks to-do](masks-todo.md), which both draw live on the canvas. Every item is built test first, and `tsc`, `biome check .`, Vitest and the Playwright run pass at the end of each section. How a picture is shown on screen has no CLI equivalent, so the engines add no CLI commands; anything they add to a service is registered in `scripts/images/commands/parity.ts` with its reason.

## Decisions

Agreed on 2026-12-01; decisions 14 to 19 added the same day.

| #   | Decision                             | Status    | Rule                                                                                                                                                                                                                                                                                                                           |
| --- | ------------------------------------ | --------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| 1   | Two engines, one core                | Decided   | WebGPU is the main engine and WebGL 2 the fallback. They are built together, feature by feature, at the same time, and share the same core engine. Shaders are unique to each engine; everything else that can be shared is shared, so neither engine is written first and rewritten for the other.                            |
| 2   | What the server still renders        | Decided   | For the canvas, the server renders only the steps the browser cannot do. It keeps thumbnails for those steps, the export and the CLI.                                                                                                                                                                                          |
| 3   | Document canvas first                | Decided   | The engines are built for the document canvas first; workflow node pictures and the workflow side preview move to the same engines later.                                                                                                                                                                                      |
| 4   | What the browser starts from         | Decided   | Each source image gets a browser-readable copy made once, at upload: lossless WebP, longest side at most 2560 px (`PREVIEW_MAX_SIZE`), cached in the browser. AI results get the same.                                                                                                                                         |
| 5   | A step with no browser version       | Decided   | The rest of the picture stays live. While the server works, the canvas shows the server's last picture for that step with the browser steps after it applied, marked "Rendering".                                                                                                                                              |
| 6   | AI does not stop the render          | Decided   | The render does not stop at an AI step. It still renders all the layers above while it waits for the AI layer to come through, with a loading icon on the canvas saying the AI is generating. A tint, or any step above the AI layer, can still be adjusted while it is processed.                                             |
| 7   | AI stand-ins                         | Decided   | While an AI step processes, the steps above it render from a browser stand-in where the tool has one, so the pixels are in the right place. Upscale's stand-in resizes the image to the upscaled size.                                                                                                                         |
| 8   | AI with no stand-in                  | Decided   | An AI tool with no stand-in, such as background removal, passes the picture before it through unchanged until its result arrives.                                                                                                                                                                                              |
| 9   | AI runs on its own                   | Withdrawn | Not needed: you still press **Run**, and the canvas shows a loading icon while it runs.                                                                                                                                                                                                                                        |
| 10  | Optimistic undo and redo             | Decided   | Undo and redo are optimistic. Most things waiting on the server can be optimistic; AI tools are covered by decisions 6 to 8.                                                                                                                                                                                                   |
| 11  | Which steps first                    | Withdrawn | Part of this to-do, not a decision: section 6.                                                                                                                                                                                                                                                                                 |
| 12  | Thumbnails                           | Decided   | The browser engines render each step's small picture at 96 px (`THUMBNAIL_MAX_SIZE`) as part of rendering the canvas, so thumbnails stay in step with it. The server keeps thumbnails only for steps with no browser version, and for the CLI.                                                                                 |
| 13  | No WebGPU and no WebGL 2             | Decided   | When neither engine starts, the canvas falls back to today's server previews, which are kept for that.                                                                                                                                                                                                                         |
| 14  | Preview size                         | Decided   | The browser renders at preview size, with pixel options (crop, resize, blur, sharpen and the like) multiplied by the preview scale. Parity is checked against Sharp's full-size render shrunk to the same size. Steps that cannot be scaled faithfully, such as `convolve` with a fixed kernel, stay server-only (decision 5). |
| 15  | Browsers in the e2e tests            | Decided   | Chromium runs both engines, with WebGPU switched on (SwiftShader); Firefox runs WebGL 2, which is what Firefox on Linux gets.                                                                                                                                                                                                  |
| 16  | Parity tolerance                     | Decided   | One rule for every step: at least 99.5% of pixels within 3/255 on every channel, and no pixel more than 32/255 off. The rule is adjusted as the parity check is run.                                                                                                                                                           |
| 17  | Texture memory limit                 | Decided   | The texture pool holds at most 512 MB, freeing cached step pictures first, least recently used first. The limit is a constant, not a value written inline, so it can be changed if it does not work well on weaker GPUs.                                                                                                       |
| 18  | Where the engine tests run           | Decided   | Vitest browser mode with `@vitest/browser-playwright`: a Vitest project runs `*.browser.test.ts` in Chromium (WebGPU and WebGL 2) and Firefox (WebGL 2).                                                                                                                                                                       |
| 19  | Where the tool-snapshots parity goes | Decided   | The `tool-snapshots` spec renders through the engines in section 4, where the canvas first shows engine pictures. Section 1 keeps the parity check in the engine tests.                                                                                                                                                        |
| 20  | Where preview copies are kept        | Decided   | A new `preview-copy` kind in the render cache (`FileRenderStore`), named by the image's content hash, or by the result key for AI results. A copy the cache freed is made again the next time it is asked for.                                                                                                                 |
| 21  | A copy that is not made yet          | Decided   | The route queues the copy's job, or finds the one already queued, and answers once the copy is made, up to 60 s. Nothing is in production yet, so there are no images uploaded before this to cover.                                                                                                                           |
| 22  | Preview copies in `.lemon` files     | Decided   | Preview copies are not put in `.lemon` files.                                                                                                                                                                                                                                                                                  |

## 1. The shared core and the two engines

- [x] Tests first: the editor picks WebGPU when it starts, WebGL 2 when it does not, and the server previews when neither does (decisions 1 and 13); a lost GPU device or context is made again, and falls back the same way when it cannot be; every engine test runs once per engine.
- [x] The core (`src/features/render-engine/`): the renderer interface each engine implements (textures, buffers, one pass, reading pixels back), the texture pool and its memory limit (decision 17), the passes a pipeline needs, worked out once for both, and the render cache by plan key. Nothing in the core knows which engine runs it.
- [x] The WebGPU engine and the WebGL 2 engine, each with only its own shaders (WGSL and GLSL) and its own calls behind the interface.
- [x] The engine runs in a Web Worker on an `OffscreenCanvas`, so rendering never holds up the pointer while painting.
- [x] The Playwright config: Chromium starts with WebGPU switched on (`--enable-unsafe-webgpu`, which gives the SwiftShader adapter, with Vulkan and ANGLE on SwiftShader too, since presenting a WebGPU canvas loses the device without them; the flags are in `src/features/render-engine/testing/browser-launch.ts`), and a Firefox project runs the engine tests on WebGL 2 (decision 15). The preview copies of decision 4 are made by Sharp, upright and in sRGB, so the browser decodes them as they are.
- [x] The parity check: the engine tests (`*.browser.test.ts`) render in each engine and browser of decision 15 and compare each picture with Sharp's, shrunk to the same size (decision 14), within the tolerance of decision 16. A step gets a browser version only once every engine passes. The `tool-snapshots` spec joins in section 4 (decision 19).

## 2. Images for the browser

- [x] Tests first: an uploaded image gets a preview copy (lossless WebP, longest side at most 2560 px), made once and named by its content, and an AI result gets one too (decision 4) (decision 20, where are preview copies kept?); the copy is served with a long cache lifetime.
- [x] The preview copy, made in the CPU workers at upload and for each AI result, and its routes (`GET /api/preview-copies/sources/<id>` and `GET /api/preview-copies/results/<key>`), in the render cache as `preview-copy` (`PreviewCopyService`, `PreviewCopyHandler`). Copy jobs are not counted toward a User's limit on waiting jobs. Preview copies are not put in `.lemon` files (decision 22).

## 3. Planning in the browser

- [x] Tests first: the browser's plan of a pipeline equals the server's, step for step and key for key, for every planner test case; a step says whether it has a browser version; a server-only step is fetched as the picture through it and the steps after it render in the browser (decision 5); an AI step that has not run, or is running, passes through a stand-in or the picture before it and the steps above it still render (decisions 6 to 8); pixel options are scaled to the preview size (decision 14); a painted layer, a document layer and a workflow layer render from what the browser fetched.
- [x] The planner split in two: the rules (step order, what is skipped, render keys, which steps run where) in `src/features/pipeline`, shared by the server and the browser, and the lookups (files, results, strokes) behind an interface each side implements. The keys are the same on both sides, so a picture the server made is found by the browser.
- [x] Pixel options (crop, resize, extend, blur, sharpen and the like) multiplied by the preview scale, and the steps that cannot be scaled faithfully, such as `convolve` with a fixed kernel, marked server-only (decision 14).
- [x] The browser fetches what the server planner reads from the database: a painting's strokes, from the stroke log by the painting's head, kept in the browser and added to as strokes are made; and the pipelines, images and strokes of the documents and workflows that document layers and workflow layers use, with the same ownership checks.
- [x] A browser-version entry per step kind and Sharp operation, and a stand-in entry per AI tool (upscale: a resize to the upscaled size), in their registries rather than in the engine.
- [x] The server planner follows decisions 6 to 8 too, for the fallback (decision 13) and for thumbnails; the export still refuses a pipeline with an AI step not run.
- [x] Server pictures the browser waits for are announced on the live-update channel when they are made, instead of being asked for every 500 ms.

## 4. The canvas on the engine

- [ ] Tests first: the canvas shows the engine's picture of the shown pipeline at once after a change, with no request to the server when the pipeline has no server-only step; zoom, pan, the navigator, **Show original**, the step views (the picture before or through a step) and the eyedropper work as before; "Rendering" shows while a server-only step is out of date (decision 5); the loading icon shows on the canvas while an AI step runs and the steps above it can still be changed (decision 6).
- [ ] The engine's canvas in place of the picture in `document-view.tsx`, with the eyedropper reading the engine's pixels.
- [ ] The fallback to today's server previews (decision 13), kept and tested.
- [ ] The parity check in the `tool-snapshots` Playwright spec: it renders each step with a browser version in each engine and browser of decision 15, and compares each with Sharp's full-size picture shrunk to the same size (decision 14), within the tolerance of decision 16 (decision 19).

## 5. Layers and painting in the engines

- [ ] Tests first, in both engines against Sharp: an image layer placed with its fit, scale, rotation and opacity and every blend mode; an embedded document layer; a document layer and a workflow layer; a painted layer with paint, eraser and smudge strokes, at every scale (decision 4 of the painting to-do).
- [ ] Layers and blend modes in the engines.
- [ ] Strokes in the engines: the dabs of `dabs.ts`, paint and eraser as drawn by `stroke-svg.ts`, and the smudge of `smudge.ts`, with the same order and falloff; paint checkpoints kept in the browser as on the server.
- [ ] The stroke being drawn rendered by the engine as it will be saved, in place of the rough live line in `paint-overlay.tsx`.

## 6. Steps in the browser

- [ ] Tests first, for each step below, in both engines against Sharp: the step's picture matches, and a blended step (mode and opacity) matches.
- [ ] Geometry: resize, extract (crop), extend, rotate, flip, flop and the upscale stand-in.
- [ ] Colour: tint, modulate, greyscale, negate, gamma, linear, recomb, opacity, threshold.
- [ ] Filters: blur, sharpen, convolve.
- [ ] The steps left on the server (CLAHE, normalise, median, trim, affine, dilate, erode and the rest) listed in the [layer pipeline](layer-pipeline.md), each to be moved over with its own parity test.

## 7. Thumbnails

- [ ] Tests first: each step's small picture comes from the engine as the canvas renders, at 96 px, and changes with the canvas; a step with no browser version keeps its server thumbnail (decision 12).
- [ ] Thumbnails from the engine in the sidebar, the server's thumbnail jobs kept for server-only steps, the CLI and the fallback.

## 8. Optimistic changes

- [ ] Tests first: undo and redo show at once and are confirmed by the server, and one the server refuses is put right as an edit is now (decision 10); every other change the editor waits on the server for shows at once where the browser can know its result.
- [ ] The history entries around the cursor sent with the document. Each already holds its forward and inverse change (`history_entries.patch`), so `shownPipeline` applies undo and redo itself instead of stopping at them.
- [ ] Each remaining wait on the server found and made optimistic, or listed with why it cannot be (decision 10).

## 9. Workflows

- [ ] Tests first: workflow node pictures and the workflow side preview come from the engines, as the document canvas does (decision 3).
- [ ] The workflow diagram and its side preview on the engines, with the same fallback.

## 10. Documentation

- [ ] [Architecture](architecture.md), the [layer pipeline](layer-pipeline.md) (where each step renders), [live updates](live-updates.md), and the glossary (browser engine, stand-in, server-only step).
