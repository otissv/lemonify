# Denoise

Denoise is an AI step that takes the noise out of a picture, such as the grain of a phone photo taken in low light, while keeping its detail, its size and its transparency (AI tools decisions 35 to 39 in the [AI tools to-do](ai-tools-todo.md)). It is a step like Upscale (decision 36): it works on the picture below it in the pipeline, its result is kept in the library under a key made from that picture and the step's settings, and it runs again only when something before it changes. A step mask limits it to part of the picture. The website offers it as Denoise in the Tools panel's AI group, and the command line offers the same thing as `pnpm images document step add <documentId> --ai denoise --settings '{"model":"scunet-real-psnr"}'`, run with `document step run`.

## Using it

On the website, add Denoise from the Tools panel and press Run in its options, or let the pending AI steps run; a progress bar and Cancel show while it works. Its only setting is the model (decision 39), and there is one, SCUNet. The step's mask chooses where the denoised picture shows, so a face can be smoothed while the background keeps its grain, or the other way round. On the command line, `ai catalogue denoise` lists the models.

## How it is built

The model is SCUNet trained for real-world noise at its best PSNR, `scunet_color_real_psnr_512.onnx` from `artiva-ai/modelos` at commit `2f55285` (74 MB), an Apache-2.0 export of Kai Zhang's SCUNet, pinned by SHA-256 in `src/lib/ai/denoise-models.json` with the SCUNet project's licence file (decision 35). It was chosen in a trial on a 1280 × 957 photo with sensor-like noise added: SCUNet raised it from 22.7 dB to 28.3 dB, the same as a copy that takes any size, which loaded and ran more slowly; NAFNet's export gave no usable picture. The export takes a fixed 512 × 512 square of RGB between 0 and 1, so `src/lib/ai/image-tiles.ts`, which Deblur shares, cuts the picture into squares that overlap by 64 pixels at least, repeats the picture's edge where a square passes it, and blends the squares back with weights that fade towards the edges another square overlaps, so no seam shows (decision 37). The same code runs on the server and in the browser, so both give the same picture. The picture keeps its own transparency.

On the server, `DenoiseEngine` is registered for Denoise in the AI tool registry and runs in the GPU pool's worker as an `ai-step` job, as Upscale does; `AiStepHandler` draws the picture before the step, the engine denoises it square by square with ONNX Runtime and reports progress after each square, and the result is recorded with `ResultService`, which tells open tabs the picture changed through the change publisher. The session is loaded once per worker.

## In the browser

Edit > AI tools has a switch for Denoise beside the global one (decision 38); it is Server by default. On Browser, the website asks the core which tool the step first in line runs, then for the picture before it, drawn as the GPU worker draws it, with the key its result is kept under (`BrowserAiSteps`). It fetches the model from `GET /api/onnx-models/scunet-real-psnr/scunet_color_real_psnr_512.onnx`, which serves the server's copy checked against its fingerprint, checks it again, keeps it in this browser's cache storage, and runs the same squares with onnxruntime-web on WebGPU. The result goes back as a PNG; the core refuses it unless the step is still first in line, the picture before it still has the same key, it is a PNG of the right size and the account is within its quota, and then keeps it exactly as a job's result. Exports, workflows and the command line always run on the server (decision 4).

## Security and privacy

Nothing about a picture leaves the machine that runs the model: ONNX Runtime's usage reports are switched off before it loads, and the browser fetches the model from this site only. The model file is used only after its SHA-256 fingerprint matches the catalogue, on the server and in the browser alike. A result sent from the browser is decoded, checked for size and written again as a clean PNG before it is kept, and only the owner of the document can ask for its picture or save a result.

## Errors

When the model cannot be loaded or fails while it runs, the person is told only that Denoise failed; ONNX Runtime's own words and the advice to check the GPU driver or set `LEMONIFY_ONNX_DEVICE=cpu` go to the server log with the job's id, or to the browser's console. A model the catalogue does not have is refused with a plain reason. A browser with no WebGPU is told so and runs nothing while the switch says Browser. Cancelling stops between squares, on the server and in the browser, and keeps nothing.

## Limits

Each 512 × 512 square takes about 0.4 s on an RTX 3080 after a 6.7 s first load (measured 2026-12-11: 3.4 s for the nine squares of a 1280 × 957 photo); on the CPU the same photo took 5.5 minutes. The model was trained on camera noise; it smooths very fine texture such as distant foliage a little, which the step's mask can keep out.
