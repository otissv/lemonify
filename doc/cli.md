# Images CLI

`pnpm images` is the project's command-line tool for working with images. It wraps two engines behind one interface: [Sharp](https://sharp.pixelplumbing.com/) (libvips) for every classic image operation, and [Upscayl](https://upscayl.org/)'s `upscayl-bin` for AI upscaling and restoration on the GPU. It is designed to be used by people at a terminal, and equally by agents and GUIs, which can discover every option as JSON Schema, pass jobs as JSON, and read results as JSON.

## Contents

1. [How it fits together](#how-it-fits-together)
2. [Requirements](#requirements)
3. [Installation and setup](#installation-and-setup)
4. [Quick start](#quick-start)
5. [Commands](#commands)
6. [Using the CLI from agents and GUIs](#using-the-cli-from-agents-and-guis)
7. [Upscale models](#upscale-models)
8. [Security](#security)
9. [Performance](#performance)
10. [Errors and exit codes](#errors-and-exit-codes)
11. [Troubleshooting](#troubleshooting)
12. [Maintenance](#maintenance)
13. [Known limitations](#known-limitations)

## How it fits together

Everything runs through a single entry point, `scripts/images/index.ts`, exposed as the `images` script in `package.json`. The first argument names a command, and everything after it belongs to that command. Each command lives in its own file under `scripts/images/commands/` and declares four things: its help text, a Zod schema describing its options, a parser that maps command-line flags onto that schema, and a function that does the work and returns a result. The shared plumbing in `scripts/images/cli.ts` turns that declaration into the behaviour every command has in common: `--help`, `--job` for passing options as JSON, `--json` for machine-readable output, and consistent error reporting. The image logic itself is not in `scripts/` at all; it lives in `src/lib/images/`, so the same functions can be used from application code and are covered by the unit tests.

The two engines have a deliberate division of labour. Sharp and Upscayl overlap in several places (output format, compression, resizing to an exact size, metadata), and in each of those Sharp is the more capable tool, so Upscayl is used for the AI inference step only. When you upscale an image, Sharp first makes sure `upscayl-bin` can read it (converting formats it cannot read and applying EXIF orientation), `upscayl-bin` then runs the model and writes a lossless PNG, and finally Sharp applies any post-processing you ask for and writes the output in its final format. This means there is one way to choose a format, one way to set quality and one way to resize, whichever command you use. For the same reason there are no separate resize or compress commands: responsive width variants and in-place compression are features of `sharp` jobs, so they combine freely with every other op in one pipeline.

`upscayl-bin` is not called directly. It is shipped, for Linux, macOS and Windows, by the `opencomic-ai-bin` npm package, whose Node API runs the binary in a long-lived background process so a model is loaded once per run rather than once per image. The project uses that API for inference, and handles model downloads itself so that every model file is verified before the binary ever sees it.

## Requirements

| Requirement                                   | Needed for                    | Notes                                                                                                                                 |
| --------------------------------------------- | ----------------------------- | ------------------------------------------------------------------------------------------------------------------------------------- |
| Node.js 22.18 or newer                        | Everything                    | The CLI is TypeScript run directly by Node's built-in type stripping, so there is no build step. The project is developed on Node 24. |
| pnpm 10                                       | Everything                    | Install scripts of dependencies are blocked in this project, and nothing in the CLI relies on one.                                    |
| A GPU with a Vulkan driver                    | `upscale` only                | Any vendor works (AMD, Intel, NVIDIA, Apple via MoltenVK). Every other command runs on the CPU.                                       |
| Network access to `raw.githubusercontent.com` | `upscale`, `models --install` | Only to download a model the first time it is used.                                                                                   |
| About 1.4 GB of disk                          | Optional                      | Only if you install every upscale model. Each model is 1–100 MB.                                                                      |

Sharp ships prebuilt libvips binaries for the common platforms, so it needs no system libraries. The Vulkan requirement for upscaling is the only thing that has to be installed outside the project, because a GPU driver cannot be installed by a package manager for Node. On Arch-based systems (including CachyOS) that means `vulkan-icd-loader` plus the driver package for your GPU (`vulkan-radeon`, `vulkan-intel` or `nvidia-utils`); on Debian and Ubuntu it means `libvulkan1` and `mesa-vulkan-drivers` (or the NVIDIA driver). On Windows and macOS the regular graphics driver is enough. You can confirm Vulkan works with `vulkaninfo --summary` from the `vulkan-tools` package. The ONNX tools (Denoise, Face restoration, Colourise, Deblur, Low-light enhance, Remove background, Click to select, Object removal, Depth map, Portrait focus, Sky selection, Person selection, Face selection and Smart crop) also need `vulkan-tools`: before loading a model on the GPU they read its free memory with `vulkaninfo`, and run the model on the CPU when it does not fit or when the GPU runs out of memory, printing "The AI model ran on the CPU: the graphics card had too little free memory." on stderr (AI tools decision 49).

## Installation and setup

The CLI is part of the project, so installing the project installs the CLI:

```bash
pnpm install
```

That pulls in `sharp` and `opencomic-ai-bin`, the second of which contains the `upscayl-bin` executable for every supported platform. There is no postinstall step and nothing to compile. Confirm it works:

```bash
pnpm images --help
```

```bash
pnpm images formats
```

`formats` prints the Sharp and libvips versions and the file types this build can read and write, which is a quick way to check that Sharp loaded correctly.

Upscale models are not downloaded at install time. Each model is fetched, verified and stored in `.tools/upscayl-models/` the first time you use it, and that folder is ignored by Git. If you would rather download models ahead of time, for example before working offline, install them by name or all at once:

```bash
pnpm images models --install 4x_NMKD-Siax_200k --install realcugan
```

```bash
pnpm images models --install-all
```

## Quick start

Resize a photo to 800 px wide, cropping to the most interesting area, and save it as WebP:

```bash
pnpm images sharp --input photo.jpg --output photo-800.webp \
  --ops '[{"op":"resize","width":800,"height":800,"fit":"cover","position":"attention"},{"op":"webp","quality":80}]'
```

Generate responsive variants of every image in a folder, with a manifest for use in `srcset`:

```bash
pnpm images sharp --input ./photos --output ./public/photos --recursive \
  --widths 480,768,1280,1920 --manifest ./public/photos/manifest.json \
  --ops '[{"op":"autoOrient"},{"op":"webp","quality":78}]'
```

Shrink every image in a folder in place, keeping a file only when the new version is smaller:

```bash
pnpm images sharp --input ./public/photos --in-place ifSmaller --recursive \
  --format-options '{"jpeg":{"quality":78,"mozjpeg":true},"png":{"quality":85,"palette":true},"webp":{"quality":78},"avif":{"quality":50}}'
```

Upscale an image 4× with the default model, then let Sharp produce a 2000 px wide AVIF:

```bash
pnpm images upscale small.jpg ./upscaled \
  --ops '[{"op":"resize","width":2000},{"op":"avif","quality":60}]'
```

Inspect an image:

```bash
pnpm images info photo.jpg --stats
```

## Commands

| Command   | Engine            | What it does                                             |
| --------- | ----------------- | -------------------------------------------------------- |
| `sharp`   | Sharp             | Runs any Sharp pipeline, written as JSON ops             |
| `info`    | Sharp             | Prints image metadata and, optionally, pixel statistics  |
| `upscale` | Upscayl and Sharp | Upscales or restores images with an AI model             |
| `models`  | —                 | Lists the upscale models, or downloads and verifies them |
| `formats` | Sharp             | Lists supported formats and library versions             |
| `schema`  | —                 | Prints the JSON Schema of each command's options         |

Every command prints its full options with `--help` (or `-h`), for example `pnpm images upscale --help`. Paths can be relative to the current directory or absolute. In the output, paths inside the current directory are shown relative to it and paths outside it are shown in full.

Several commands accept either a single file or a folder. With a folder, every supported image directly inside it is processed; add `--recursive` to include subfolders, in which case the folder structure is recreated under the destination. An output folder that sits inside the source folder is skipped while scanning, so you can safely write results next to the originals.

### `sharp`: any Sharp pipeline

`sharp` exposes all of Sharp: every chainable operation, every input option and the process-wide settings. A pipeline is a list of ops, each an object whose `op` field names the Sharp method and whose other fields are that method's arguments. Arguments that Sharp takes by position get names (`rotate` takes `angle` and `background`; `gamma` takes `gamma` and `gammaOut`; `boolean` takes `operand` and `operator`), and option objects are flattened into the op. Methods that only switch something on or off, such as `flip` or `greyscale`, take an optional `enabled` field that defaults to true. The output format is set by the last format op (`jpeg`, `png`, `webp`, `avif`, `gif`, `tiff`, `heif`, `jxl`, `jp2`, `raw`, `toFormat` or `tile`) or, if there is none, by the output file's extension.

The ops are not a script that runs step by step. Sharp builds one libvips pipeline per image and applies its stages in a fixed order of its own; only the relative order of `rotate`, `extract` and `resize` matters (an `extract` given before a `resize` crops the original, one given after crops the resized image). Each op sets one stage of that pipeline, so giving the same op twice keeps only the last one rather than applying it twice. To apply an operation more than once, for example to resize, sharpen and resize again, run two jobs. The one exception the CLI adds is `--widths`, described below, which resizes after all the other ops.

| Option                    | Meaning                                                                                                                                                                                     |
| ------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `--input <path>`          | An image file, or a folder of images. Repeat it to pass several images to be joined into one with `options.join`. Leave it out when `options.create` or `options.text` generates the image. |
| `--output <path>`         | The output file, or the output folder when the input is a folder or `--widths` is given                                                                                                     |
| `--in-place <mode>`       | Overwrite each source instead of writing to `--output`: `always`, or `ifSmaller` to keep the original unless the result is smaller                                                          |
| `--widths <list>`         | Comma-separated widths; writes one file per width, named `<name>-<width>.<ext>`                                                                                                             |
| `--manifest <file>`       | With `--widths`, also write a JSON manifest of every source's size and variants                                                                                                             |
| `--ops <json>`            | The array of ops                                                                                                                                                                            |
| `--format-options <json>` | Encoder options per format, such as `{"jpeg":{"quality":78}}`, used for whichever format each output is written in                                                                          |
| `--options <json>`        | Input options, as passed to `sharp(input, options)`: `create`, `text`, `join`, `raw`, `density`, `pages`, `page`, `animated`, `failOn`, `limitInputPixels`, `autoOrient` and the rest       |
| `--settings <json>`       | Process settings: `concurrency`, `cache`, `simd`, `block`, `unblock`                                                                                                                        |
| `--recursive`             | Include subfolders of a folder input                                                                                                                                                        |
| `--dry-run`               | List every file the job would read and write, and which already exist, without writing anything                                                                                             |

The ops cover these groups of Sharp methods:

| Group               | Ops                                                                                                                                                                                                 |
| ------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Geometry            | `resize`, `extend`, `extract`, `trim`, `rotate`, `autoOrient`, `flip`, `flop`, `affine`                                                                                                             |
| Filters and tone    | `sharpen`, `median`, `blur`, `dilate`, `erode`, `flatten`, `unflatten`, `gamma`, `negate`, `normalise`/`normalize`, `clahe`, `convolve`, `threshold`, `boolean`, `linear`, `recomb`, `modulate`     |
| Colour and channels | `tint`, `greyscale`/`grayscale`, `pipelineColourspace`/`pipelineColorspace`, `toColourspace`/`toColorspace`, `removeAlpha`, `ensureAlpha`, `extractChannel`, `joinChannel`, `bandbool`, `composite` |
| Output format       | `jpeg`, `png`, `webp`, `gif`, `avif`, `heif`, `tiff`, `jxl`, `jp2`, `raw`, `toFormat`, `tile`                                                                                                       |
| Metadata            | `keepMetadata`, `keepExif`, `withExif`, `withExifMerge`, `keepIccProfile`, `withIccProfile`, `keepXmp`, `withXmp`, `withMetadata`, `withDensity`                                                    |
| Control             | `timeout`                                                                                                                                                                                           |

Every field of every op, input option, setting and format option, with its type, range and default, is listed in the [Sharp job reference](cli-sharp-reference.md).

Writing JSON inline gets awkward for longer pipelines, so every JSON option also accepts `@path/to/file.json` to read the value from a file, or `-` to read it from standard input. A few examples of what the command can do:

```bash
# Watermark the bottom-right corner, sharpen, and keep the EXIF data
pnpm images sharp --input photo.jpg --output stamped.jpg \
  --ops '[{"op":"composite","images":[{"input":"logo.png","gravity":"southeast"}]},{"op":"sharpen","sigma":1},{"op":"keepExif"},{"op":"jpeg","quality":85,"mozjpeg":true}]'

# Convert a whole folder to greyscale AVIF, keeping the folder structure
pnpm images sharp --input ./scans --output ./scans-avif --recursive \
  --ops '[{"op":"greyscale"},{"op":"avif","quality":55}]'

# Create a transparent 64 × 64 canvas without any input file
pnpm images sharp --output blank.png \
  --options '{"create":{"width":64,"height":64,"channels":4,"background":"#0000"}}'

# Render text as an image
pnpm images sharp --output caption.png \
  --options '{"text":{"text":"<span foreground=\"white\">Lemonify</span>","rgba":true,"dpi":150}}'

# Put two images side by side
pnpm images sharp --input left.png --input right.png --output pair.png \
  --options '{"join":{"across":2}}'

# Make Deep Zoom tiles (writes pyramid.dzi and pyramid_files/)
pnpm images sharp --input big.tif --output ./tiles/pyramid.dz --ops '[{"op":"tile","size":512}]'
```

When the input is a folder, each output keeps its source file's name. If the ops change the format, the extension changes to match, so `photo.png` converted with an `avif` op is written as `photo.avif`. Two sources that would end up with the same output name, such as `photo.jpg` and `photo.png` converted to AVIF, are refused with an `OutputCollisionError` before anything is written. Sharp reports the format of AVIF output as `heif`, since AVIF is stored in a HEIF container.

#### Responsive variants with `--widths`

`--widths` writes one copy of each source per width, named `<name>-<width>.<ext>`, for use in `srcset`; `--output` is then always a folder, even for a single input file. The extension comes from the last format op, or is the source's own when there is none. A source is never enlarged: widths larger than the image are skipped, and an image narrower than the largest width contributes its own width as its largest variant. With `--manifest`, a JSON file maps each source's path (relative to the input folder) to its width, height and variants, with each variant's path relative to `--output`.

Because Sharp keeps only one resize per pipeline, a job with `--widths` runs in two stages. The ops that change pixels (crops, rotations, filters, colour, a `resize` of your own, and so on) run once per source into a lossless intermediate that keeps the source's metadata and animation frames; that intermediate is then resized to each width, and the output ops (format, metadata and `timeout`) are applied to every variant. So `--widths` always resizes after every other op, and an `extract` that crops a 1200 px image to 600 px produces variants of at most 600 px. Width variants cannot be combined with `--in-place`, `options.join`, a generated image or the `tile` op.

```bash
# AVIF variants of one hero image, sharpened after cropping to a 16:9 banner
pnpm images sharp --input hero.jpg --output ./public/img --widths 640,1280,2560 \
  --ops '[{"op":"resize","width":2560,"height":1440,"fit":"cover","position":"attention"},{"op":"sharpen"},{"op":"avif","quality":60}]'
```

#### In-place compression with `--in-place`

`--in-place` rewrites each source file instead of writing to `--output`, keeping its name and format. With `ifSmaller` a file is only replaced when the new version is smaller, so running the same job twice is safe; with `always` every file is replaced. In place, only formats Sharp can both read and write are picked up from a folder, and a format op that would change a file's format (an `avif` op on a JPEG, say) is refused with an `InPlaceFormatError`, since the file would keep a misleading extension. Each file is encoded in memory first and then swapped in with a rename, so an error never leaves a half-written file. In-place jobs cannot be combined with `--output`, `--widths`, several inputs or the `tile` op.

#### Encoder options per format with `--format-options`

`--format-options` gives encoder options per output format. They apply to whichever format each output is written in, which is what a mixed folder needs: a JPEG gets the `jpeg` options and a PNG the `png` options. When a format op is also given, its own fields take precedence over the matching `--format-options` entry. To scale down only images that are wider than a limit while compressing, add a `resize` op with `withoutEnlargement`:

```bash
pnpm images sharp --input ./public --in-place ifSmaller --recursive \
  --ops '[{"op":"autoOrient"},{"op":"resize","width":2560,"withoutEnlargement":true}]' \
  --format-options '{"jpeg":{"quality":78,"mozjpeg":true},"png":{"quality":85,"palette":true,"compressionLevel":9},"webp":{"quality":78},"avif":{"quality":50}}'
```

### `info`: metadata and statistics

`info` prints what Sharp reads from an image: dimensions, format, colour space, channels, alpha, density, orientation, page count and more. With `--stats` it also measures the pixels: the minimum, maximum, mean and standard deviation of each channel, plus entropy, sharpness and the dominant colour. Binary blocks such as EXIF, ICC and XMP data are reported as their size in bytes, so the output is always valid JSON. The terminal output is a one-line summary per image; add `--json` to see every field.

| Option        | Default | Meaning                                                   |
| ------------- | ------- | --------------------------------------------------------- |
| `<source>`    | —       | An image file, or a folder of images                      |
| `--stats`     | off     | Also compute per-channel and whole-image pixel statistics |
| `--recursive` | off     | Include subfolders of a folder source                     |

```bash
pnpm images info ./photos --recursive --stats --json
```

`info` reads every format this Sharp build supports, including GIF, TIFF, SVG and HEIF.

### `upscale`: AI upscaling and restoration

`upscale` runs an AI model over each source and writes the results into the destination, keeping file names. It accepts any format Sharp reads, and applies the EXIF orientation before upscaling so portrait photos come out the right way up. The chosen model is downloaded and verified on first use. As described in [How it fits together](#how-it-fits-together), `upscayl-bin` only does the AI step: the output format, exact size, quality and metadata come from `--ops`, which takes the same ops as the `sharp` command. Without `--ops`, each output is written in the same format as its source.

| Option                     | Default                                       | Meaning                                                                                                                                               |
| -------------------------- | --------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------- |
| `--model <name>`           | `4x_NMKD-Siax_200k`                           | A model from the catalogue; see `pnpm images models`                                                                                                  |
| `--model-path <dir>`       | none                                          | Use your own ncnn model from this folder…                                                                                                             |
| `--model-name <name>`      | none                                          | …loading `<name>.param` and `<name>.bin`…                                                                                                             |
| `--model-scale <n>`        | none                                          | …which upscales by this factor                                                                                                                        |
| `--scale <n>`              | 2×, or the model's smallest when it has no 2× | One of the scales the model offers                                                                                                                    |
| `--noise <-1..3>`          | the model's default                           | Denoise level, for models that have one                                                                                                               |
| `--iterations <1-3>`       | `1`                                           | Run the model again on its own output (Upscayl's "double upscayl")                                                                                    |
| `--tile-size <px>`         | auto                                          | Tile size, at least 32; `0` means auto                                                                                                                |
| `--max-tile-size <px>`     | `2048`                                        | Upper limit for the automatic tile size                                                                                                               |
| `--memory-percent <1-100>` | `50`                                          | Share of GPU memory automatic tiling may plan for                                                                                                     |
| `--gpu <id>`               | `auto`                                        | A device index, or a list such as `0,1` for several GPUs                                                                                              |
| `--threads <n>`            | binary default                                | Worker threads for loading, processing and saving                                                                                                     |
| `--tta`                    | off                                           | Test-time augmentation: about 8× slower, slightly better results                                                                                      |
| `--fp32`                   | off                                           | Force 32-bit floating-point inference                                                                                                                 |
| `--ops <json>`             | none                                          | Sharp ops applied to the upscaled image                                                                                                               |
| `--recursive`              | off                                           | Include subfolders and keep their structure                                                                                                           |
| `--dry-run`                | off                                           | List the files the upscale would read and write, with upscaled sizes and the model's install state; runs no model, downloads nothing and needs no GPU |

`--scale` and `--noise` are checked against what the chosen model supports, and the error says what is available, so `--scale 8` with a model that offers 2, 3 and 4 fails before anything runs. `--iterations` multiplies the scale with each pass: two passes at 4× give 16×.

```bash
# Anime artwork: RealCUGAN at 2× with light denoising, two passes
pnpm images upscale cover.png ./out --model realcugan --scale 2 --noise 0 --iterations 2

# Remove JPEG artifacts without changing the size
pnpm images upscale ./scans ./clean --recursive --model 1x_NMKD-Jaywreck3-Lite_320k

# Upscale for print: Upscayl's own model, then an exact 4000 px wide TIFF
pnpm images upscale photo.jpg ./print --model upscayl-standard-4x \
  --ops '[{"op":"resize","width":4000},{"op":"tiff","compression":"lzw"}]'

# Your own model, stored as ./my-models/my-model-2x.param and .bin
pnpm images upscale photo.jpg ./out --model-path ./my-models --model-name my-model-2x --model-scale 2
```

### `models`: the model catalogue

`models` lists every model `upscale` can run, with its category, scales, download size and whether it is installed. Installed means every file is present with the expected size; the full checksum is verified whenever a model is installed or used.

| Option              | Meaning                                                      |
| ------------------- | ------------------------------------------------------------ |
| `--category <name>` | Only list `upscale`, `descreen` or `artifact-removal` models |
| `--install <name>`  | Download and verify a model; repeat for several              |
| `--install-all`     | Download and verify every model (about 1.1 GB)               |

### `credits`: LUTs and models that need credit

`credits` lists the standard LUTs and the models whose licence requires credit (CC BY 4.0), each with its authors, the licence and where it is published, the same list as Help > Credits on the website (AI tools decision 8). Models under other licences need no credit and are not listed.

### `keys`: key bindings

`keys list`, `set`, `unset`, `reset`, `export` and `import` show and change the keys that do things in the editor, as the signed-in user (see `--user`). They reach the same feature as the Keyboard shortcuts dialog on the website: the defaults come from the repository, your changes are kept on the server, and the keys are written as `mod+shift+z` (`mod` is Ctrl, or Cmd on a Mac). A key the browser keeps, such as `mod+w`, or one another action already has is refused and the other action is named. `keys list` shows the pages each action applies on (`home`, `document`, `workflow`; `contexts` in `--json`); a key does nothing on a page its action does not apply on. The full guide is in [docs/keybindings.md](../docs/keybindings.md).

`api-key create <name> [--access read|full]`, `api-key list` and `api-key cancel <keyId>` manage the keys that apps and scripts on other machines use the website's API with, as Account, API keys does on the website. The key is printed once, when it is made, and only its hash is kept; it may only read unless `--access full` is given. `api-key list` shows how each key starts and when it was last used, and a cancelled key stops working at once. The commands themselves need no key. `api document` prints the API as an OpenAPI document: every endpoint, and in `info.description` a guide to signing in, paging, trying again and handling each error, which the website shows at `/developers`.

`agent list`, `agent approve <address> [--access read|full]` and `agent remove <agentId>` show, approve and remove the AI agents that may act for you over MCP, as Account, Agents does on the website. The address is the `https://` address the agent is known by. An agent that is not approved yet asks you on the website when it signs in, so `agent approve` only saves that step; it may only read unless `--access full` is given. A removed agent is refused from its next request on. See [authentication](../docs/authentication.md#agents).

`webhook create <url> [--event job.finished|run.finished]...` has an app told each time one of your exports, AI steps or workflow runs ends, as Account, Webhooks does on the website. It prints the secret the messages are signed with, this once. The address starts with `https://` and is on the public internet. `webhook list` shows them with when each last took a message, `webhook test <webhookId>` has a test sent, `webhook deliveries <webhookId>` lists what was sent and why it was not taken, `webhook turn-on <webhookId>` sends to one again after it was turned off, and `webhook remove <webhookId>` removes it. The web server sends the messages, or `worker` when no server is running. See [running it](../docs/running-it.md#webhooks).

`activity list` lists what was done with your account, newest first and a page at a time: sign-ins, keys, agents and webhooks made and removed, and deletions of several things at once, each with when it was and what it was done through. The website shows the same under Account, Activity.

### `source search` and `source similar`: finding images by meaning

`source search <text>` finds your images whose file name holds every word of `<text>`, then those whose caption does, then those whose read text does, then those whose picture is close to `<text>` in meaning, as the library page's search box does on the website (AI tools decisions 77 to 82, 90 and 96). Name matches come first, then caption matches, then text matches, each newest first; meaning matches follow, closest first: those scoring within 0.03 of the best one, at most 50. `source similar <id>` lists your other images closest to that one, at most 50, as **More like this** does on the website (decision 83); it compares the numbers kept for each image and runs no model. Both print `matches` (each with its `source`, `by` as `name`, `caption`, `text` or `meaning`, and a meaning match's `score`, 1 at best), `waiting` (how many images are not worked out yet, and so cannot be found by meaning) and `notice` (why meaning matches are missing, when they are). Each image is worked out once by a CPU worker when it is uploaded, and the images already in the library by one job per person at startup; `source search` works its text out the same way and waits for it up to a minute, so the first search on a new server, while the SigLIP 2 models (1.5 GB) download into `.tools/onnx-models`, prints only name matches with the notice that search by meaning is not ready yet. `source similar` fails with exit code 7 while the image is still waiting and 4 when the model could not read it. Postgres needs the pgvector extension. See [search by meaning](../docs/search-by-meaning.md).

### `source caption`: an image's caption

`source caption <id>` prints the image's caption (AI tools decisions 85 to 90): `state` is `waiting` until the Florence-2 base model on the CPU workers has captioned it, `none` when the model could not read it or found nothing in it to name, and `written` when it has one; `text` is the caption and `writtenBy` is `model` or `person`. `source caption <id> "<text>"` keeps `<text>` (1 to 500 characters, quoted as one argument) as the caption instead and prints it; the model never writes over a caption you wrote. It is the same caption the library page's details panel shows and edits on the website. The caption is written into every export of the image, and every workflow output made from it, as its alt text, and `source search` matches it. Each image is captioned once by a CPU worker when it is uploaded, and the images already in the library by one job per person at startup, after the model (1.1 GB) downloads into `.tools/onnx-models`. See [captions](../docs/captions.md).

### `source text` and `source text-script`: the text in an image

`source text <id>` prints the text read in the image by PaddleOCR on the CPU workers (AI tools decisions 92 to 96), one line per line of text, or "(waiting to be read)" or "(no text)"; with `--json` it prints `state` (`waiting`, `none` or `read`) and `text`. It is the same text the library page's details panel shows on the website, read-only, and `source search` matches it after captions. `source text-script` prints the scripts the text can be read in, each with the languages it reads, with yours marked `*`; Latin is the default. `source text-script <script>` chooses another, as **Account > Text in pictures…** does on the website (decision 93): all your images are read again in the background, and their old text is still found until then. Each image is read once by a CPU worker when it is uploaded, and the images already in the library by one job per person at startup. See [text reading](../docs/text-reading.md).

### `lut`: LUTs and LUT export

`lut import <path>` adds a `.cube` file (1D or 3D) or a Hald PNG to your library under the name of its file, also when its colours are those of a standard LUT or of another of yours; one whose name and colours both match a LUT of yours is not added again, and `added` is then false (LUT lab decision 10), `lut list` lists your LUTs, `lut list --standard [--category <id>] [--subcategory <id>]` lists the standard LUTs that ship with Lemonify with each one's name, category, subcategory and description, which every user can use in a LUT step and nobody can delete (`credits` says who made them), `lut categories` lists the categories and subcategories and their ids, `lut usage <id>` lists the documents, the workflows and the recipes of your other LUTs that use one, and `lut delete <id>…` deletes those nothing uses. `lut export <documentId> --out <path> [--grid 17|33|65] [--format cube|hald]` bakes the document's colour steps into a LUT, writes the file and keeps the LUT in your library; `leftOut` in its output lists each step a LUT cannot hold and why. A Hald image holds only square grids, so `--format hald` uses 16, 36 or 64.

A LUT step is added with `document step add <documentId> --lut <lutId> [--lut-input srgb|linear] [--blend <json>]` and changed with `document step set <documentId> <stepId>` and `--lut`, `--no-lut`, `--lut-input` or `--blend`, whose opacity says how much of the LUT shows.

Every LUT has a recipe, the list of colour steps it is edited with ([LUT lab](../docs/lut-lab-todo.md) decision 2). Yours is your own, also of a standard LUT, and it is kept as you edit it; the LUT itself stays as it is.

| Command                                                                               | What it does                                                                                                                                                                |
| ------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `lut edit <lutId>`                                                                    | Prints the recipe with the id of each step. One never edited holds a single LUT step, the LUT itself.                                                                       |
| `lut undo <lutId>`, `lut redo <lutId>`                                                | Undo and redo the changes made to it, on the website or here.                                                                                                               |
| `lut step add <lutId>`                                                                | Adds `--op <name> [--options <json>]` or `--lut <lutId> [--lut-input srgb\|linear]`, with `--blend`, `--index` and `--into <groupId>`. A step a LUT cannot hold is refused. |
| `lut step set <lutId> <stepId>`                                                       | Replaces its `--options` or `--blend`, or a LUT step's `--lut`, `--no-lut` and `--lut-input`.                                                                               |
| `lut step move`, `remove`, `enable`, `disable`, `rename`, `reset`, `group`, `ungroup` | As the `document step` commands of the same name.                                                                                                                           |

### `ai tools`, `ai catalogue` and `export formats`

`ai tools` lists the AI tools a step can run, the same list the Tools panel's AI group shows, and `ai catalogue <tool>` lists the models that tool offers with the scales each supports for Upscale and the blur each takes away for Deblur, marking the model (or, for Deblur, the blur) a new step starts with. `export formats` lists the formats `export --format` can write on this machine, in the order the export picker shows them; Sharp builds differ, so each format is tried on a tiny image once. All three act as the signed-in user (see `--user`) and come from the same core calls the website makes (`app.aiTools.list`, `app.aiTools.catalogue` and `app.renders.exportFormats`).

### `document step paint` and `document step clear-painting`: painting a pixel layer

`document step paint <documentId> <stepId> --strokes <json>` adds strokes to a pixel layer's painting, as the brush on the website does, each stroke its own change that `document undo` takes back; the image itself is never changed. `--strokes` takes one stroke or a list (inline, `@file.json`, or `-` for stdin). A stroke is `{"tool": "paint", "colour": "#ff8000", "brush": {"size": 12, "hardness": 80, "opacity": 100, "flow": 100, "spacing": 10}, "points": [[x, y, pressure], ...]}`, or the same with `"tool": "eraser"` and no colour, which erases the layer's image and painting alike, as an eraser does in any image editor; the image file is kept. A smudge, `{"tool": "smudge", "strength": 50, "brush": {"size": 30, "hardness": 50, "spacing": 10}, "points": [...]}`, drags the colour under its start along its path, taking only the layer's own pixels; `strength` (1 to 100) says how far, and it has no colour, opacity or flow. A clone, `{"tool": "clone", "brush": {...}, "offset": [dx, dy], "sampling": "before", "points": [...]}`, copies the layer's own pixels from `offset` away under the brush (the source of each point is the point plus the offset, in the layer's coordinates, and is transparent past the layer's edge), and a heal, the same with `"tool": "heal"`, copies the same way and blends the copy into the pixels around the stroke with no seam. `sampling` is `"before"` (the layer as it was before the stroke) or `"live"` (the layer as the stroke paints it, so a stroke can copy what it has just put down). These are what the website's Clone and Heal tools save; the website's source and Aligned setting only decide the offset each stroke gets. Points are in the layer's own coordinates, which are the canvas's while the layer is at scale 100, unturned and not moved, and pressure is 0 to 1. A stroke may give an `id` (a UUID) and a `clip` (four `[x, y]` corners); left out, the command makes a new id and cuts the stroke to the canvas as the layer is placed now, as the website does. Every stroke is checked before any is painted, and a mistake is reported with its field, such as `strokes.1.brush.size`. `document step clear-painting <documentId> <stepId>` takes the whole painting away as one change. Both take `--preview <path>` to write the picture after the change. Painting is on pixel layers only, and only in documents. A fill, `{"tool": "fill", "colour": "#ff8000", "opacity": 100, "outline": [[x, y], ...]}`, covers a closed outline of 3 to 4096 corners with one colour by the non-zero rule, faded by its opacity (1 to 100) and cut to its clip like any stroke; it has no brush or points. `--shape <json>` takes the same strokes with a `"shape"` in place of their points or outline and makes the stroke from it in the core, exactly as the website's shape tools (Rectangle, Ellipse, Line, Polyline and Curve) do: `{"tool": "paint", "colour": "#ff8000", "brush": {...}, "shape": {...}}` draws the shape's outline with any brush tool (paint, eraser, smudge, clone or heal, each with its own settings) at full pressure, and `{"tool": "fill", "colour": "#ff8000", "opacity": 100, "shape": {...}}` fills a closed one. A shape is in the layer's own coordinates and is one of `{"kind": "line", "from": [x, y], "to": [x, y]}`, `{"kind": "polyline", "points": [[x, y], ...], "closed": false}`, `{"kind": "rectangle", "from": [x, y], "to": [x, y]}` (opposite corners, along the layer's sides), `{"kind": "ellipse", "centre": [x, y], "radii": [across, down]}` or `{"kind": "curve", "from": [x, y], "control1": [x, y], "control2": [x, y], "to": [x, y]}` (a cubic Bézier); curves and ellipses are drawn as corners no more than a twentieth of a pixel from the true curve, at most 4096. Only a rectangle, an ellipse or a closed polyline can be filled. A gradient, `{"tool": "gradient", "type": "linear", "from": [x, y], "to": [x, y], "stops": [{"colour": "#000000", "at": 0}, {"colour": "#ffffff", "at": 100}], "opacity": 100}`, blends between 2 to 16 colour stops (each `at` 0 to 100, in order) over the whole part of the layer on the canvas, along the line from `from` to `to` for `"linear"` or outwards from `from` to as far as `to` for `"radial"`, keeping the end colours past either end; it is what the website's Gradient tool saves. A paint bucket fill, `{"tool": "bucket", "colour": "#ff8000", "opacity": 100, "at": [x, y], "tolerance": 32, "contiguous": true}`, fills the area of similar colour around `at`: a pixel is filled when each of its channels (red, green, blue and alpha) is within `tolerance` (0 to 255) of the pixel at `at`, and `contiguous` says whether only pixels joined to it are filled or every similar pixel on the canvas. The core finds the area once, from the layer's own pixels at full size (its image and its painting, as the strokes before it in the list leave them), and saves it with the stroke, so the server and the website draw the same pixels; a bucket takes no `area` or `clip`, a point off the canvas is refused, and so is an area of more than 100,000 runs (raise the tolerance or fill a smaller part). The website's Paint bucket asks the same core for the same area. Give `--strokes` or `--shape`, not both; each takes one item or a list, and a mistake is reported with its field, such as `shape.0.shape`. `pnpm images schema "document step paint"` prints the full JSON Schema of both. A clear, `{"tool": "clear"}`, takes the layer's image and painting away inside its selection, as Delete does on the website, and is refused when nothing is selected on the layer. Every stroke is made under the layer's selection when it has one (see `document select`): it changes only the pixels the selection covers, and keeps a copy of it, so changing the selection later leaves the strokes painted before as they were.

### `document select`: selecting part of a pixel layer

`document select <documentId> <stepId>` sets what is selected on a pixel layer, as the website's marquees, lassos, magic wand and **Select** menu do, as one change that `document undo` takes back; the selection is saved in the document and painting is then kept to it. A shape is given in the layer's own coordinates with one of `--rectangle x1,y1,x2,y2` (opposite corners), `--ellipse x,y,across,down` (centre and radii), `--lasso <json>` (a closed outline `[[x, y], ...]` of 3 to 4096 points, inline, `@file.json` or `-` for stdin), `--wand x,y` (the area of similar colour around the point, found from the layer's own pixels as the paint bucket finds it, with `--tolerance n`, 0 to 255, default 32, and `--every-similar` for every similar pixel rather than only those joined to the point) or `--all` (all of the layer over the canvas). `--mode` says how the shape joins what is selected: `new` (the default) selects the shape alone, and `add`, `subtract` and `intersect` add it, take it away or keep only the overlap. Then, in this order, `--invert` selects what was not selected over the canvas, `--feather r` softens the edge over about `r` layer pixels (up to 250), and `--grow n` or `--shrink n` moves the edge out or in by `n` whole pixels (1 to 250). `--none` selects nothing, so painting reaches the whole layer again. Inverting, feathering, growing or shrinking with nothing selected is refused with "Select an area first.", and so are a shape taken from or overlapping nothing, options that do not go together (two shapes, `--none` with anything else, `--grow` with `--shrink`, or `--tolerance` without `--wand`), and a selection of more than 64 steps. It takes `--preview <path>`. `--strength` (0 to 100, default 100) joins the shape only that much, so 50 selects it halfway (masks decision 19). Select and Mask's refinements (masks decision 13) come after `--invert` and before `--grow`, in this order: `--smooth r` rounds off a jagged edge over about `r` layer pixels and leaves it hard, `--feather r`, `--contrast p` sharpens a soft edge by `p` percent (1 to 100; 100 makes it hard), and `--shift-edge p` moves a soft edge out by `p` percent, or in when below 0 (-100 to 100, not 0); a hard edge stays where it is, so feather or smooth it first. `--colour-range <#rrggbb,...>` is a shape like the others: Color Range (masks decision 13) selects every pixel by how near it is to 1 to 8 colours, fully at them and less further away, not at all past `--fuzziness` (0 to 200, default 40), from the layer's own pixels as the magic wand reads them; the greys are kept as an image in your library named `colour-range.png`, which the selection loads as a mask. Quick Mask (masks decision 13) has two options, each given on its own: `--paint <json>` lays brush strokes in greys on the selection, each its own change (white selects, black takes away, greys select partly; strokes as `document step paint-mask` takes them, in the layer's own coordinates), and `--part <json>` adds a part as a mask's list takes it (a shape, gradient or image); the selection becomes a mask over the layer, which they change, and stays a selection.

### `document step add --mask-layer` and `document step set --mask`: mask layers

`document step add <documentId> --mask-layer [--mask <json>]` adds a mask layer: a step that makes everything below it in its list transparent where its mask is black, partly where grey, and leaves the steps after it alone. In an embedded document layer it masks only that layer's picture; in a group it acts as if the group were not there. Without `--mask` it shows everything. `document step set <documentId> <stepId> --mask <json>` gives it a new mask as one change that `document undo` takes back, and `document step reset` makes it show everything again. A mask is `{"density": 100, "steps": [...]}`, worked out in order from black over the canvas, in canvas pixels: `{"op": "shape", "mode": "add", "shape": {...}}` with the shapes `document select` takes (`rectangle`, `ellipse`, `lasso` or `area`) and a `mode` of `add`, `subtract` or `intersect`, each shape, gradient and image part taking an optional `"strength"` (0 to 100, default 100) that joins it only that much, so 50 moves each pixel halfway (masks decision 18); `{"op": "gradient", "mode": "add", "gradient": {"type": "linear", "from": [x, y], "to": [x, y]}}`, showing fully at `from` and not at all at `to` (`"radial"` fades out from `from` to as far as `to`); `{"op": "image", "mode": "add", "image": {"sourceId": "<id>", "channel": "brightness"}}`, one of your library images by its brightness or its transparency (`"alpha"`), placed like a layer with `fit`, `anchor`, `x`, `y`, `scale` and `rotation`, at most 8 images; `{"op": "invert"}`; `{"op": "feather", "radius": r}` and `{"op": "blur", "radius": r}` (up to 250; a blur softens more, as Photoshop's Gaussian Blur); `{"op": "grow", "by": n}` (below 0 shrinks); Select and Mask's `{"op": "smooth", "radius": r}`, `{"op": "contrast", "amount": p}` and `{"op": "shift-edge", "by": p}`, as `document select` explains; `{"op": "levels", "inputBlack": 0, "inputWhite": 255, "gamma": 1, "outputBlack": 0, "outputWhite": 255}`; and `{"op": "curves", "points": [[0, 0], [128, 160], [255, 255]]}` (2 to 16 points, left to right). `density` (0 to 100, default 100) makes the whole mask hide less. A mask has at most 64 steps, and a mistake is reported with its field, such as `mask.steps.0.radius`. `pnpm images schema "document step add"` prints the full JSON Schema. Both take `--preview <path>`.

### `document step add --gradient-layer` and `--colour-layer`: fill layers

`document step add <documentId> --gradient-layer [--settings <json>]` adds a gradient layer and `--colour-layer [--settings <json>]` a colour layer, as **Gradient layer** and **Colour layer** in the Tools browser or the Edit menu do on the website. Each covers the whole canvas with what its settings give and stays editable. `--settings` takes the layer's fill beside the pixel layer settings (opacity, blend, fit, scale, rotation, anchor, x, y), each optional. A gradient layer's fill is `type` (`linear` or `radial`), `from` and `to` (where it starts and ends, `[across, down]` as a percentage of the canvas from -1000 to 1000, so `[0, 50]` is the middle of the left edge and a radial gradient fades out from `from` to as far as `to`) and `stops` (2 to 16 colour stops, each `{"colour": "#rrggbb", "at": 0-100}`, in order), as the gradient tool's; it starts black to white from left to right. A colour layer's fill is a `colour` (`#rrggbb`), black to start, and how much it covers is the layer's `opacity`, e.g. `'{"colour":"#ff8000","opacity":50}'`. `document step set <documentId> <stepId> --settings <json>` with only fill settings changes the fill as one change that `document undo` takes back, keeping the fill settings it does not give; with only placement settings it places the layer as for any layer; both together are refused. A layer mask (`document step set --mask`) limits where either shows. Both take `--preview <path>`.

### `document step set` mask flags: a step's own mask, clipping masks and loading a mask

Every step other than a mask layer can carry a mask of its own (masks decisions 3, 5 and 7), set on `document step set <documentId> <stepId>` as one change that `document undo` takes back, as the step's options under Mask do on the website. `--mask <json>` gives the step a new mask in the form `document step add --mask-layer` describes, keeping whether it is on and pinned; `--mask-enabled on|off` switches it on or off, keeping it; `--mask-pinned on|off` pins a layer's own mask to the canvas, so it stays put when the layer moves, scales or turns, or lets it follow the layer again; and `--no-mask` deletes it, so the step shows everywhere. A switch on a step with no mask is refused, and a mask layer has neither switch and no `--no-mask`: switch the layer off or remove it instead. `--mask-from-selection reveal|hide` gives a pixel layer with a selection a mask, replacing any it has (masks decision 26), that shows or hides what is selected, and selects nothing (masks decision 11). `--mask-from-transparency` gives a pixel layer a mask, replacing any it has, that shows it as far as its own image and painting are opaque, as **From transparency** in the sidebar's mask menu does (masks decision 24): the transparency is saved to the library as `transparency.png`, which the mask reads, and the layer's pixels are not changed, so a partly see-through pixel shows through both and ends up fainter; it is refused for a step that is not a pixel layer, that has a mask or that has nothing to read. `--copy-mask-from <stepId>` gives the step a copy of another step's mask, lying where it shows on the canvas now, in the step's own coordinates, and replaces its own mask; `--move-mask-from <stepId>` does the same and takes the mask from the other step, as one change (masks decision 17). `--clipped on` clips the step to the step below it in its pipeline or group, so it shows only where that step has pixels, or where a step that draws none has its mask showing; several steps in a row can be clipped to the same step, the lowest step of a list is refused, and `--clipped off` takes the clip away (masks decision 14). `--mask-from-selection`, `--mask-from-transparency`, `--no-mask`, `--clipped` and the two transfer flags are each given on their own. `document select <documentId> <layerId> --load-mask <stepId>` loads what a step's mask shows onto a pixel layer's selection, greys included, with `--mode` and `--strength` as for any shape (masks decision 16). Each takes `--preview <path>`.

The website also shows the mask being edited on the canvas, tinted or alone (masks section 6). That is about the screen only, so the command line has nothing to match; `--preview` shows the picture the mask makes.

### `document step mask-colour-range`: masking by colour

`document step mask-colour-range <documentId> <stepId> --from <layerId> --colours <#rrggbb,...> [--fuzziness n] [--mode add|subtract|intersect] [--strength n]` adds Color Range (masks decision 13) to the end of a step's mask's list, or a mask layer's, as one change that `document undo` takes back, as Color Range in the mask's options does on the website. Each pixel shows by how near pixel layer `--from` is there to 1 to 8 colours, fully at them and not at all past `--fuzziness` (0 to 200, default 40). The greys are worked out once from the layer as it is saved and kept as an image in your library named `colour-range.png`, which the part reads by its brightness. A layer's own mask that follows it takes its colours from that layer only; a mask layer, a pinned mask and the mask of a step that is not a layer take them from any pixel layer, laid over the canvas where it lies. A step with no mask is refused. Takes `--preview <path>`.

### `document step add --ai denoise`: denoising with AI

`document step add <documentId> --ai denoise --settings '{"model":"scunet-real-psnr"}'` adds a Denoise step, as **Denoise** in the Tools panel's AI group does on the website (AI tools decisions 35 to 39). It takes the noise out of the picture below it with SCUNet, keeping its size and its transparency; its only setting is the model, and `ai catalogue denoise` lists the models with the one a new step starts with. Like Upscale it is an AI step: it runs when `document step run <documentId>` runs the pending AI steps, on the server's GPU, and its result is kept in your library, so exports and later edits read it and the model does not run again until something before the step changes. A step mask limits it to part of the picture. The model sees the picture in overlapping 512 × 512 squares, blended where they overlap, so no seam shows. The model (74 MB) is downloaded into `.tools/onnx-models` the first time, checked against its SHA-256 fingerprint and kept with its licence file; it runs on the GPU through WebGPU, or on the CPU with `LEMONIFY_ONNX_DEVICE=cpu`, which is much slower (minutes for a 1280 px picture). See [denoise](../docs/denoise.md).

### `document step add --ai face-restore`: restoring faces with AI

`document step add <documentId> --ai face-restore --settings '{"model":"restoreformer-pp","strength":100}'` adds a Face restoration step, as **Face restoration** in the Tools panel's AI group does on the website (AI tools decisions 41 to 45). It finds every face in the picture below it scoring 0.5 or more with YuNet, restores each with RestoreFormer++ at 512 × 512 and blends it back over a soft edge, keeping the picture's size, the rest of the picture and its transparency. `strength` (a whole number from 0 to 100) mixes each restored face with the original; at 0 the picture passes through unchanged. `ai catalogue face-restore` lists the models with the one a new step starts with. Like Denoise it is an AI step: it runs when `document step run <documentId>` runs the pending AI steps, on the server's GPU, and its result is kept in your library, so exports and later edits read it and the models do not run again until something before the step changes. A step mask limits it to part of the picture. The two models (294 MB and 233 KB) are downloaded into `.tools/onnx-models` the first time, checked against their SHA-256 fingerprints and kept with their licence files; they run on the GPU through WebGPU, or on the CPU with `LEMONIFY_ONNX_DEVICE=cpu` (5 to 10 s a face). See [face restoration](../docs/face-restoration.md).

### `document step add --ai colourise`: colourising with AI

`document step add <documentId> --ai colourise --settings '{"model":"ddcolor-large","strength":100}'` adds a Colourise step, as **Colourise** in the Tools panel's AI group does on the website (AI tools decisions 60 to 64). It gives the picture below it plausible colour with DDColor, keeping the picture's own lightness at full size, its size and its transparency; the model works out the colour at 512 × 512 and it is scaled to the picture. `strength` (a whole number from 0 to 100) mixes the model's colour with grey of the same lightness; changing it with `document step set <documentId> <stepId> --settings` never runs the model again, because the result is kept at full Strength and Strength is drawn over it. `ai catalogue colourise` lists the models with the one a new step starts with. Like Denoise it is an AI step: it runs when `document step run <documentId>` runs the pending AI steps, on the server's GPU, and its result is kept in your library, so exports and later edits read it and the model does not run again until something before the step changes. A step mask limits it to part of the picture. The model (980 MB) is downloaded from Lemonify's `models-ddcolor-1` GitHub release into `.tools/onnx-models` the first time, checked against its SHA-256 fingerprint and kept with its licence file (Apache 2.0); it needs about 2.4 GB of graphics memory and runs on the GPU through WebGPU, or on the CPU with `LEMONIFY_ONNX_DEVICE=cpu` (about 2 s a picture). See [colourise](../docs/colourise.md).

### `document step add --ai deblur`: sharpening blur with AI

`document step add <documentId> --ai deblur --settings '{"blur":"motion","strength":100}'` adds a Deblur step, as **Deblur** in the Tools panel's AI group does on the website (AI tools decisions 65 to 70). It sharpens the picture below it with Restormer, keeping its size and its transparency: `blur` is `motion`, for a picture smeared by movement, or `focus`, for a picture slightly out of focus, and each runs its own model, so changing it runs the step again. `strength` (a whole number from 0 to 100) mixes the sharpened picture with the picture before the step; changing it with `document step set <documentId> <stepId> --settings` never runs the model again, because the result is kept at full Strength and Strength is drawn over it. `ai catalogue deblur` lists the models by the blur each takes away, with the one a new step starts with. Like Denoise it is an AI step: it runs when `document step run <documentId>` runs the pending AI steps, on the server's GPU, in 512 × 512 squares that overlap and are blended, and its result is kept in your library, so exports and later edits read it and the model does not run again until something before the step changes. A step mask limits it to part of the picture. The models (106 MB each) are downloaded from Lemonify's `models-restormer-1` GitHub release into `.tools/onnx-models` the first time each is used, checked against their SHA-256 fingerprints and kept with their licence file (MIT); each needs about 5.7 GB of graphics memory and runs on the GPU through WebGPU (about 0.7 s a square), or on the CPU with `LEMONIFY_ONNX_DEVICE=cpu` (about 15 s a square). See [deblur](../docs/deblur.md).

### `document step add --ai low-light`: brightening a dark photo with AI

`document step add <documentId> --ai low-light --settings '{"model":"cidnet-generalization","strength":100}'` adds a Low-light enhance step, as **Low-light enhance** in the Tools panel's AI group does on the website (AI tools decisions 71 to 76). It brightens the picture below it with HVI-CIDNet, keeping its size and its transparency. `model` is the one model `ai catalogue low-light` lists. `strength` (a whole number from 0 to 100) mixes the brightened picture with the picture before the step; changing it with `document step set <documentId> <stepId> --settings` never runs the model again, because the result is kept at full Strength and Strength is drawn over it. There is no brightness setting. It runs when `document step run <documentId>` runs the pending AI steps, on the server's GPU, in 512 × 512 squares that overlap and are blended, and its result is kept in your library. A step mask limits it to part of the picture. The model (8 MB) is downloaded from Lemonify's `models-cidnet-1` GitHub release into `.tools/onnx-models` the first time it is used, checked against its SHA-256 fingerprint and kept with its licence file (MIT); it needs about 1.5 GB of graphics memory and runs on the GPU through WebGPU (about 0.1 s a square), or on the CPU with `LEMONIFY_ONNX_DEVICE=cpu` (about 0.9 s a square). See [low-light enhance](../docs/low-light.md).

### `document step remove-background`: removing the background with AI

`document step remove-background <documentId> <stepId> [--from <layerId>] [--model <name>] [--mode add|subtract|intersect] [--strength n]` works out which pixels of a pixel layer are its subject with BiRefNet lite on the server's GPU, and adds that matte to a step's mask as one change that `document undo` takes back, as Remove background in the mask options does on the website (AI tools decisions 1 and 5). The layer's own pixels are never changed: the mask hides the background, and every mask tool can correct it. A step with no mask is given one that shows only the subject. The matte is worked out from pixel layer `--from`, the step itself when it is a pixel layer; a layer's own mask that follows it is made from that layer only, while a mask layer, a pinned mask and the mask of a step that is not a layer take any pixel layer, laid over the canvas where it lies. The matte is kept as an image in your library named `remove-background.png`, which the part reads by its brightness. The command queues a GPU job and waits for it, so a running web server's GPU worker does it when there is one. The model (115 MB) is downloaded into `.tools/onnx-models` the first time, checked against its SHA-256 fingerprint and kept with its licence file. It runs on the GPU through WebGPU, or on the CPU with `LEMONIFY_ONNX_DEVICE=cpu` (about 25 s for a picture on a desktop CPU). Takes `--preview <path>`.

### `document step depth-map`: a depth map with AI

`document step depth-map <documentId> <stepId> [--from <layerId>] [--model <name>] [--mode add|subtract|intersect] [--strength n]` works out how near each pixel of a pixel layer is with Depth Anything V2 Small on the server's GPU, and adds that depth to a step's mask as one change that `document undo` takes back, as Depth map in the mask options does on the website (AI tools decisions 21 to 24). The nearest pixels are white and the farthest black, so the step shows most on what is near; the depth is relative to the picture, not in metres. Use `--mode subtract` on a mask that shows everything to keep what is far instead. `--from`, `--mode` and `--strength` work as they do for `document step remove-background`. The layer's own pixels are never changed, and a step with no mask is given one that shows only what is near. The depth is kept as an image in your library named `depth-map.png`. The model sees the picture with its long side at 518 pixels and the depth is scaled back to the layer's size. The model (50 MB) is downloaded into `.tools/onnx-models` the first time, checked against its SHA-256 fingerprint and kept with its licence file; it runs on the GPU through WebGPU, or on the CPU with `LEMONIFY_ONNX_DEVICE=cpu` (about 0.3 s a picture). Takes `--preview <path>`. See [depth map](../docs/depth-map.md).

### `document step sky-selection`: selecting the sky with AI

`document step sky-selection <documentId> <stepId> [--from <layerId>] [--model <name>] [--mode add|subtract|intersect] [--strength n]` works out which pixels of a pixel layer are sky with Sky-Segmentation on the server's GPU, and adds that selection to a step's mask as one change that `document undo` takes back, as Sky selection in the mask options does on the website (AI tools decisions 31 to 34). The sky, clouds included, is white and everything else black, so the step shows on the sky; use `--mode subtract` on a mask that shows everything to keep the land instead. `--from`, `--mode` and `--strength` work as they do for `document step remove-background`. The layer's own pixels are never changed, and a step with no mask is given one that shows only the sky. The selection is kept as an image in your library named `sky-selection.png`. The model sees the picture at 320 × 320 and the selection is scaled back to the layer's size. The model (168 MB) is downloaded into `.tools/onnx-models` the first time, checked against its SHA-256 fingerprint and kept with its licence file; it runs on the GPU through WebGPU, or on the CPU with `LEMONIFY_ONNX_DEVICE=cpu` (about 0.2 s a picture). Takes `--preview <path>`. See [sky selection](../docs/sky-selection.md).

### `document step person-selection`: selecting people with AI

`document step face-selection <documentId> <stepId> [--from <layerId>] [--model <name>] [--mode add|subtract|intersect] [--strength n]` finds the faces of a pixel layer with YuNet on the server's GPU and adds them to a step's mask as one change that `document undo` takes back, as Face selection in the mask options does on the website (AI tools decisions 50 to 54). Each face is covered by a white ellipse a quarter larger than the face, with a soft edge, and everything else is black, so the step shows on the faces: give a Blur step this mask to blur faces for privacy. `--from`, `--mode` and `--strength` work as they do for `document step remove-background`. The layer's own pixels are never changed, and a step with no mask is given one that shows only the faces. The faces are kept as an image in your library named `face-selection.png`. YuNet sees a 640 × 640 square, so the picture is searched whole and then in overlapping tiles of 640 and 320 pixels, which finds the small faces of a crowd. The model (233 KB) is downloaded into `.tools/onnx-models` the first time, checked against its SHA-256 fingerprint and kept with its licence file; it runs on the GPU through WebGPU, or on the CPU with `LEMONIFY_ONNX_DEVICE=cpu` (about 1.4 s for a 2048 × 1150 crowd photo). Takes `--preview <path>`. See [face selection](../docs/face-selection.md).

A resize can crop to its subject, as **Subject (AI)** under Smart crop in a resize's Position options does on the website (AI tools decisions 55 to 59): `document step add <documentId> --op resize --options '{"width":1080,"height":1350,"position":"subject"}'`, or `document step set <documentId> <stepId> --options` with `"position":"subject"`. It needs a width, a height and the cover fit, the only fit that crops; anything else is refused in plain words on the step, such as "Subject (AI) needs a width and a height." U²-Net finds the main subject of the picture before the step, and Sharp's Attention then chooses the crop inside the box around that subject, widened to the crop's size along each side where the subject fits in it, so the whole subject is kept whenever it fits and the most striking part of it when it does not; with no subject found, Attention chooses over the whole picture. U²-Net's matte of the picture before the step is worked out by `document step run <documentId> [<stepId>]`, on the server's GPU, as an AI step's result is, and kept under the key of that picture, so a new width, height or fit uses it again and only a change before the step needs another run; until then the step waits, as an AI step does, and the document cannot be exported. In a workflow each input picture gets its own run. The model (176 MB) is downloaded into `.tools/onnx-models` the first time, checked against its SHA-256 fingerprint and kept with its licence file (Apache 2.0); it runs on the GPU through WebGPU, or on the CPU with `LEMONIFY_ONNX_DEVICE=cpu` (under a second a picture). See [smart crop](../docs/smart-crop.md).

`document step person-selection <documentId> <stepId> [--from <layerId>] [--model <name>] [--mode add|subtract|intersect] [--strength n]` works out which pixels of a pixel layer are people, hair included, with BiRefNet portrait on the server's GPU, and adds that selection to a step's mask as one change that `document undo` takes back, as Person selection in the mask options does on the website (AI tools decisions 46 to 48). The people are white and everything else black, so the step shows on the people; use `--mode subtract` on a mask that shows everything to keep the background instead. `--from`, `--mode` and `--strength` work as they do for `document step remove-background`. The layer's own pixels are never changed, and a step with no mask is given one that shows only the people. The selection is kept as an image in your library named `person-selection.png`. The model sees the picture at 1024 × 1024 and the selection is scaled back to the layer's size. It runs only on the server. The model (490 MB) is downloaded into `.tools/onnx-models` the first time, checked against its SHA-256 fingerprint and kept with its licence file; it runs on the GPU through WebGPU (10 to 20 s a picture on an RTX 3080, with up to 9.6 GB of VRAM), or on the CPU with `LEMONIFY_ONNX_DEVICE=cpu` (30 to 75 s a picture). Takes `--preview <path>`. See [person selection](../docs/person-selection.md).

### `document step click-select`: selecting an object with AI

`document step click-select <documentId> <stepId> [--point x,y]... [--exclude x,y]... [--box left,top,width,height] [--from <layerId>] [--model <name>] [--mode add|subtract|intersect] [--strength n]` selects an object on a pixel layer with SAM 2.1 tiny on the server's GPU, from points on the object (`--point`, more than once), points on what to leave out (`--exclude`, more than once) and a box around it, and adds the selection to a step's mask as one change that `document undo` takes back, as Click to select in the mask options does on the website (AI tools decisions 12 to 15). Points and the box are in the pixel layer's own coordinates, the canvas's while the layer is at scale 100, unturned and not moved (`document step coordinates` converts otherwise, and a point left of or above the image is written `--point=-3,4`); at least one `--point` or a `--box` is needed, at most 32 points, and every point and the whole box must lie on the layer's pixels. The layer's own pixels are never changed, and a step with no mask is given one that shows only what is selected. `--from` works as it does for `document step remove-background`. The selection is kept as an image in your library named `click-select.png`; the clicks are not kept. The model (78 MB in four files) is downloaded into `.tools/onnx-models` the first time, checked against its SHA-256 fingerprints and kept with its licence file; it runs on the GPU through WebGPU, or on the CPU with `LEMONIFY_ONNX_DEVICE=cpu` (about 4 s a picture). Takes `--preview <path>`.

### `document step remove-object`: removing an object with AI

`document step remove-object <documentId> <layerId> [--rect left,top,width,height]... [--area <path>] [--model <name>]` fills an area of a pixel layer with what was likely behind it, with LaMa on the server's GPU, and adds the fill as a new pixel layer named "Object removal" just above the layer, placed as the layer is and transparent outside the area, as one change that `document undo` takes back, as the Object removal tool does on the website (AI tools decisions 16 to 20). Give the area as rectangles (`--rect`, more than once; one that starts with a minus is written `--rect=-3,4,10,10`), as a greyscale PNG the size of the layer's own pixels that is white where to fill (`--area`), or both, in the layer's own pixels (`document step coordinates` converts from the canvas). The area must cover some of the layer. The layer's own pixels are never changed. The fill is kept as an image in your library named `object-removal.png`. The model fills one crop around the area, twice its larger side, scaled to 512 pixels and back, so a large area comes out softer than a small one. The model (208 MB) is downloaded into `.tools/onnx-models` the first time, checked against its SHA-256 fingerprint and kept with its licence file; it runs on the GPU through WebGPU, or on the CPU with `LEMONIFY_ONNX_DEVICE=cpu` (about 1.7 s a picture). Prints the document and the new layer's id. Takes `--preview <path>`. See [object removal](../docs/object-removal.md).

### `document step portrait-focus`: Portrait focus with AI

`document step portrait-focus add <documentId> [--focus <0..1> | --focus-at x,y] [--strength <0..100>] [--depth-of-field <0..1>] [--parent <id>] [--index <n>] [--model <name>]` adds a Portrait focus step, as Tools > AI > Portrait focus does on the website (AI tools decisions 25 to 30). It blurs the picture before it more the farther each pixel is from the focus. The depth is worked out once, from the picture before the step, with Depth Anything V2 Small on the server's GPU; it is kept with the document, not in your library (decision 40), so previews and exports never run the model again. `--focus` is the depth kept sharp, 0 farthest to 1 nearest (default 1); `--focus-at x,y` reads it from the depth at a point of the canvas, in canvas pixels, as clicking with the Focus tool does; `--strength` is the blur farthest from the focus (default 50); `--depth-of-field` is the width of the sharp band (default 0.15). The step goes at the end of the pipeline unless `--parent` and `--index` say where. Adding the step and saving its depth are two changes that `document undo` takes back one at a time. Prints the document and the step's id. `document step portrait-focus set <documentId> <stepId>` changes the same settings, leaving those not given; `document step set --settings '{"focus":0.4}'` does too. When the picture before the step changes, the step says its depth is out of date and keeps blurring with the old one stretched to fit; `document step portrait-focus depth <documentId> <stepId> [--model <name>]` works it out again. A step after an AI step that has not run is refused until that step runs. Portrait focus is not offered in workflows. All three take `--preview <path>`. See [portrait focus](../docs/portrait-focus.md).

### `document step paint-mask`: painting a mask

`document step paint-mask <documentId> <stepId> --strokes <json>` paints brush strokes on a step's own mask or on a mask layer, as the brush and eraser do on the website once the mask is clicked in the sidebar, each stroke its own change that `document undo` takes back (masks decisions 6 and 10). A stroke is `{"tool": "paint", "colour": "#000000", "brush": {...}, "points": [[x, y, pressure], ...]}` with the brush `document step paint` takes; the colour must be a grey, black hiding and white showing. Strokes are kept in the mask's stroke log with no limit on how many but the owner's stroke storage, and the mask's painting is laid after its other steps the first time it is painted. Points are in the mask's own coordinates: the canvas's for a mask layer, a pinned mask or the mask of a step that is not a layer, and the layer's own for a pixel layer's mask that follows it. A mask that follows an embedded document, document or workflow layer is pinned first. Shapes, gradients and images are parts of the mask's list, set with `document step set --mask <json>`. Takes `--preview <path>`.

### `document step coordinates`: where a pixel layer sits on the canvas

`document step coordinates <documentId> <stepId>` prints what an agent needs to paint at a point of the canvas on a pixel layer that is moved, scaled or turned, since strokes are kept in the layer's own coordinates, which are the canvas's only while the layer is at scale 100, unturned and not moved. It prints `{"coordinates": {...}}` with `canvas` (the canvas size), `placement` (the layer's `anchor`, `fit`, `x` and `y` offset, `scale` in percent and `rotation` in degrees clockwise), `layerCorners` (the layer's own surface, its image at scale 100 or the canvas for an empty layer, as placed now: its four corners in canvas coordinates, clockwise from its own top left) and `canvasCorners` (the canvas's four corners in the layer's own coordinates, clockwise from the canvas's top left, which is also what a stroke made now is cut to). A canvas point's place between the canvas's corners is its place between `canvasCorners`, so a point to paint follows from them. The numbers come from the same core conversion the website's brush places its strokes with (`src/features/painting/layer-space.ts`), so a stroke painted at the converted point lands where the canvas point was. It changes nothing, works on pixel layers only, and refuses a step that is not one or is not in the pipeline.

### `document sample`: the colour the canvas shows at a point

`document sample <documentId> --at x,y` prints the colour the editor's canvas shows at a point, as the eyedropper takes it: the whole document as shown, every layer, blend and step, read from the same preview `document preview` writes, at the pixel the eyedropper reads for the same point, so both give the same colour. The point is in canvas pixels from the top left corner, x from 0 up to the canvas width and y from 0 up to its height; fractions are fine, and the pixel the point falls in is read. A point off the canvas is refused with a message naming the canvas size. It prints `at`, `canvas` (its size), `colour` as `#rrggbb`, opaque, or `null` where the picture is transparent, and, as `document preview` does, the AI steps still waiting (`pending`) and the steps left out (`problems`). It changes nothing.

### Looking at a detail of the preview

`document preview` takes `--crop x,y,w,h`, `--scale <n>` and `--grid <n>`, and every command that edits a document takes the same as `--preview-crop`, `--preview-scale` and `--preview-grid` beside `--preview`. They are in the picture's own pixels, which for the whole document are the canvas's, the same coordinates strokes and `document sample` use. `--crop` writes only that part of the picture, as whole numbers inside it; a crop reaching past the picture is refused with a message naming its size. `--scale` gives each of the picture's own pixels that many pixels in the file, keeping each one sharp when it is made bigger so a detail can be seen; the file is at most 8192 pixels on a side. `--grid` draws a labelled magenta line every so many of the picture's own pixels, on the file only, never on the document, to read off where things are; the lines must end up at least 12 pixels apart, so a fine grid needs a larger scale. `--crop` replaces `--region` and `--scale` replaces `--width`; giving both of a pair is refused, and the `--preview-` options without `--preview` are refused too. The preview's result says the `crop`, `scale` and `grid` it was written with.

### Painting with an agent

An agent paints a document the way a person does on the website, through the same core: strokes on a pixel layer, each one change that undo takes back. The commands above fit together as a loop. The first step is working out where to paint. Strokes and shapes are kept in the layer's own coordinates, which are the canvas's pixels while the layer is at scale 100, unturned and not moved; `document show` gives the canvas size and the layer's step id, and for a layer that is placed any other way `document step coordinates` gives the canvas's corners in the layer's own coordinates, so a canvas point converts by its place between them. The second is taking colours from the picture with `document sample`, which reads the canvas as shown, as the eyedropper does. The third is painting: `--shape` turns a line, polyline, rectangle, ellipse or curve into a stroke in the core, filled or drawn with a brush tool, and `--strokes` takes hand-made points, a gradient over the whole layer, or a paint bucket fill whose area the core finds from the layer's own pixels. The fourth is looking, in the same command, with `--preview` and `--preview-crop`, `--preview-scale` and `--preview-grid`, which show the part that changed, enlarged, with a grid labelled in the same pixels the strokes use and drawn on the file only. Last comes checking, by sampling where the stroke should be or reading the grid, and fixing with `document undo`.

```bash
lemonify document show "$DOC" --json
lemonify document step coordinates "$DOC" "$LAYER" --json
lemonify document sample "$DOC" --at 100,60 --json
lemonify document step paint "$DOC" "$LAYER" --shape @shapes.json --preview /tmp/look.png --preview-crop 40,20,120,80 --preview-scale 2 --preview-grid 20 --json
lemonify document sample "$DOC" --at 100,60 --json
lemonify document undo "$DOC" --json
```

Each stroke is its own change, so a list of five strokes takes five undos, and every stroke in a list is checked before any is painted. A preview is made from the same picture the editor shows, so a grid or crop never touches the document. The images-cli skill has the same loop with a worked `shapes.json`.

### `formats` and `schema`

`formats` lists every format the installed Sharp build knows about, whether it can read and write it, and the file extensions it recognises, together with the Sharp and libvips versions. `schema` prints the JSON Schema of the options each command accepts, which is described in the next section.

## Using the CLI from agents and GUIs

Every command has the same machine interface, built from three parts, and the commands that write files add a fourth: a dry run.

**`--job <json>`** passes all of a command's options as one JSON object instead of flags. The object has the same shape as the command's schema, so `{"input":"in","output":"out","variants":{"widths":[640,1280]}}` is equivalent to `pnpm images sharp --input in --output out --widths 640,1280`. Like the other JSON options, it accepts inline JSON, `@file.json`, or `-` for standard input, which avoids any shell quoting. When `--job` is used it must be the command's only argument (apart from `--json`).

**`schema`** prints the JSON Schema (draft 2020-12) of each command's options, so a GUI can generate forms and an agent can validate a job before running it. `pnpm images schema` prints every command's schema keyed by command name, and `pnpm images schema upscale` prints one. The schemas include enumerations (model names, fit modes, colour spaces), ranges and short descriptions. The schema for `sharp` covers every op and option and is about 68 KB.

**`--json`** changes the output to a single JSON document, and can appear anywhere on the command line. On success the result is printed to standard output as `{"command": "<name>", "result": …}`, where the result is the same data the human-readable output is built from: output paths, dimensions, formats, byte sizes and so on. On failure, an error object is printed to standard error instead and the exit code is 1.

```bash
echo '{"input":"photo.jpg","output":"thumb.webp","ops":[{"op":"resize","width":320},{"op":"webp"}]}' \
  | pnpm -s images sharp --job - --json
```

```json
{
  "command": "sharp",
  "result": [
    {
      "source": "/home/me/project/photo.jpg",
      "sourceBytes": 448343,
      "outputs": [
        {
          "file": "/home/me/project/thumb.webp",
          "written": true,
          "info": {
            "format": "webp",
            "width": 320,
            "height": 240,
            "channels": 3,
            "premultiplied": false,
            "hasAlpha": false,
            "size": 13774
          }
        }
      ]
    }
  ]
}
```

A `sharp` result has one entry per source, each with an `outputs` array: one output normally, one per width with `--widths`. `sourceBytes` is the size of a single source file (`null` for joined or generated images), and `written` is `false` when `--in-place ifSmaller` kept the original because the result was not smaller.

**`--dry-run`** (or `"dryRun": true` in a job) on `sharp` and `upscale` makes the same checks as a real run, so a job that would fail on validation, clashing output names, a format change in place or an output over its source fails the same way. Instead of writing anything, it reports every file the job would read and write. Each write has a `kind` (`file`, `variant`, `inPlace` or `manifest`) and an `exists` flag that shows which files would be replaced. An `upscale` dry run also gives each output's size after the model passes, before any `--ops`. It reports the model and scale, and whether the model is `installed`, `partial`, `missing` (downloaded on the real run) or `custom`. It runs no model and downloads nothing, so it works without a GPU. A `sharp` dry run with `--widths` runs the pixel ops in memory to learn the image size, so its variant names are exact; everything else reads only file headers. Running a job with `dryRun` through the library's real runners (`runSharpJob`, `upscaleImages`) is refused rather than silently ignored; dry runs go through `planSharpJob` and `planUpscale`.

```bash
pnpm -s images sharp --input ./photos --in-place ifSmaller --recursive --dry-run --json
```

```json
{
  "command": "sharp",
  "result": {
    "dryRun": true,
    "reads": ["/home/me/project/photos/a.jpg"],
    "writes": [
      {
        "file": "/home/me/project/photos/a.jpg",
        "source": "/home/me/project/photos/a.jpg",
        "kind": "inPlace",
        "exists": true
      }
    ]
  }
}
```

A dry run of `--in-place ifSmaller` lists every file it may rewrite; which ones are actually replaced depends on the encoded size, which only a real run knows.

Use `pnpm -s` (silent) when another program reads the output, so pnpm does not print its own header before the JSON.

## Upscale models

The catalogue has 50 models in three categories. All of them run on `upscayl-bin`, and every file is pinned by SHA-256 in `src/lib/images/upscale-models.json`.

| Category           | Models | What they do                                                                     |
| ------------------ | ------ | -------------------------------------------------------------------------------- |
| `upscale`          | 29     | Enlarge images by 2×, 3× or 4× (waifu2x models: 2×, 4× or 8×)                    |
| `descreen`         | 10     | Remove halftone and screentone dot patterns from scanned print, at the same size |
| `artifact-removal` | 11     | Repair JPEG and compression damage, at the same size                             |

The models come from two sources. Forty-six come from the [opencomic-ai-models](https://github.com/ollm/opencomic-ai-models) repository, at the commit `opencomic-ai-bin` 1.6.1 is built against. They are a mix of OpenComic's own models (`opencomic-ai-*`, trained for comics and manga), the Real-ESRGAN, Real-CUGAN and waifu2x families, and community ESRGAN models such as Siax and Nomos. Models from that repository that are not open, or whose licence could not be found, are left out (`EXCLUDED_MODELS` in `scripts/images/model-licences.ts`). The other four are Upscayl's own models (`upscayl-standard-4x`, `upscayl-lite-4x`, `high-fidelity-4x` and `digital-art-4x`), taken from the [Upscayl repository](https://github.com/upscayl/upscayl) at a fixed commit.

Every model is under an open licence. The ones whose licence requires credit (CC BY 4.0) are listed by `credits` below, under Help > Credits on the website, and in [model-credits.md](model-credits.md), which `scripts/images/pin-models.ts` generates with the catalogue.

Some reasonable starting points are `4x_NMKD-Siax_200k` (the default) or `upscayl-standard-4x` for photos, `realcugan` or `realesrgan-x4plus-anime` for anime and illustrations, `opencomic-ai-upscale-balanced-v3` for comics, `RealESRGAN_General_x4_v3` when speed matters, and `1x_NMKD-Jaywreck3-Lite_320k` for heavily compressed JPEGs. Within the OpenComic families, `compact` and `fast` versions are the smallest and quickest, the unsuffixed or `quality` versions are the largest and best, and `lite` and `balanced` versions sit in between.

Licences differ by model, so check them before commercial use. The opencomic-ai-models repository is MIT-licensed. OpenComic's own models are licensed CC BY 4.0, which requires crediting "OpenComic AI by Oleguer Llopart Mora" wherever their output is used or shared. Upscayl's four models are in an AGPL-3.0 repository. The community models each have their own licence, listed on [OpenModelDB](https://openmodeldb.info/), and some of them are non-commercial.

You can also run any ncnn model of your own with `--model-path`, `--model-name` and `--model-scale`. Custom models are not checksummed, since the project has nothing to compare them against; a custom model's name may not be the same as a catalogue model's name.

## Security

Model files are executable input to a native binary, so the project treats them as untrusted until they have been verified. Every file of every catalogue model is listed with its SHA-256 and size in `src/lib/images/upscale-models.json`, and is downloaded from a URL that names a specific Git commit, so the content behind each URL never changes. Before a model is used, each of its files is hashed; a file that is missing or does not match is downloaded again, and a download is accepted only if its hash matches the pinned value. Downloads are written to a temporary `.part` file and renamed into place only after verification, so an interrupted or tampered download never leaves a usable file behind. Because the files are always present and verified before inference starts, `opencomic-ai-bin`'s own downloader, which does not verify checksums, is never triggered.

All options, including every JSON value, are validated with Zod before anything runs. Unknown keys in JSON objects are rejected rather than ignored, for every command, so a misspelled option fails loudly instead of being silently dropped. Errors are reported without stack traces. The CLI reads and writes only the paths you give it, plus `.tools/upscayl-models/` for models and the system temporary folder for intermediate upscale files, which are deleted when each image is finished.

## Performance

Sharp is fast and runs on the CPU, using all cores by default. For batch work you can tune it with `--settings`: `concurrency` sets the number of libvips threads, `cache` sets or disables its operation cache, and `simd` switches vector instructions on or off. The `timeout` op stops processing of an image that takes longer than a given number of seconds, which is useful when processing untrusted input.

Upscaling runs on the GPU and is much slower, so its settings matter more. By default the tile size is chosen automatically from the model's measured memory use and the GPU's available memory; `--memory-percent` controls how much of that memory may be planned for, and `--max-tile-size` caps the tile size. Larger tiles are faster but need more memory, and lowering either value is the fix for out-of-memory errors. `--tta` improves quality slightly by running each tile eight times with different rotations, at roughly eight times the cost. Model size is the biggest factor: compact models of 1–5 MB are many times faster than the 33–100 MB ESRGAN models, so `RealESRGAN_General_x4_v3` or an OpenComic `compact` model is a good choice for large batches. Each `upscale` run keeps one `upscayl-bin` process alive with the model loaded, so processing a folder in one run is much faster than running the command once per image.

## Errors and exit codes

The exit code is 0 on success and 1 on any error. In human-readable mode the error message is printed to standard error, followed by the command's help text when the problem was with the command line. With `--json`, standard error contains one JSON object:

```json
{
  "error": {
    "type": "ImageOptionsError",
    "message": "Invalid image options:\n  - ops.0.fit: Invalid option: expected one of \"contain\"|\"cover\"|\"fill\"|\"inside\"|\"outside\"",
    "issues": [
      "ops.0.fit: Invalid option: expected one of \"contain\"|\"cover\"|\"fill\"|\"inside\"|\"outside\""
    ]
  }
}
```

`issues` is present for validation errors and gives one line per problem, each starting with the path to the field. `usage` is present for command-line errors and contains the help text.

| Type                                     | Meaning                                                                                                |
| ---------------------------------------- | ------------------------------------------------------------------------------------------------------ |
| `CliUsageError`                          | Unknown command or flag, wrong number of paths, or invalid JSON in a JSON option                       |
| `ImageOptionsError`                      | An option failed validation; see `issues`                                                              |
| `ImageSourceError`                       | A source is missing, unreadable, or not a supported image                                              |
| `OutputCollisionError`                   | Two sources would be written to the same output file                                                   |
| `SharpTargetError`, `UpscaleTargetError` | An output would overwrite its own source                                                               |
| `InPlaceFormatError`                     | An `--in-place` job's format op would change a file's format                                           |
| `SharpOperationError`                    | Sharp rejected an op (the message names it, as in `ops[1] (resize)`) or failed while processing a file |
| `ModelDownloadError`                     | A model file could not be downloaded                                                                   |
| `ModelChecksumError`                     | A downloaded model file did not match its pinned SHA-256; nothing was written                          |
| `UpscaleEngineError`                     | `upscayl-bin` failed on an image, for example because no Vulkan GPU was found                          |

## Troubleshooting

**`Upscaling "…" failed: Invalid GPU Device`** means `upscayl-bin` could not find a Vulkan device. Check that a Vulkan loader and driver are installed (see [Requirements](#requirements)) and that `vulkaninfo --summary` lists your GPU. Containers and sandboxes often have no GPU access at all, in which case upscaling has to run outside them.

**Out-of-memory errors or a crash during upscaling** usually mean the tiles are too large for the GPU. Try `--memory-percent 30` or a fixed `--tile-size 256`.

**`Model file … failed verification`** means a download did not match its pinned checksum. It is safe to try again, since nothing was written. If it keeps failing, something between you and GitHub is changing the file, and you should not work around the check.

**`Cannot download model file`** means the model host could not be reached. Install the model on a machine with network access with `pnpm images models --install <name>`, then copy `.tools/upscayl-models/` across.

**An `--ops` value fails with `invalid JSON`** is almost always shell quoting. Put the JSON in a file and pass `--ops @ops.json`, or pipe it in with `--ops -`.

**An op seems to be ignored** when it appears twice in `--ops`: Sharp keeps only the last of each op, and applies them in its own pipeline order (see the [`sharp` command](#sharp-any-sharp-pipeline)). Split the work into two jobs.

## Maintenance

The model manifest is generated, not written by hand. After upgrading `opencomic-ai-bin`, or after moving the Upscayl commit pinned in `src/lib/images/upscale-models.ts`, regenerate it with:

```bash
node --disable-warning=ExperimentalWarning scripts/images/pin-models.ts
```

The script reads the model list from `opencomic-ai-bin` and the Upscayl models from the pinned commit, downloads every file once (about 1.4 GB), and rewrites `src/lib/images/upscale-models.json` with fresh checksums and sizes. Review the diff before committing it: an existing file whose checksum changed without a version or commit change is a warning sign. When `opencomic-ai-bin` changes the commit it downloads from, update `OPENCOMIC_MODELS_URL` in `src/lib/images/upscale-models.ts` to match first.

The [Sharp job reference](cli-sharp-reference.md) is generated from the same Zod schemas. After changing an op, option or job field, regenerate it with:

```bash
node --disable-warning=ExperimentalWarning scripts/images/gen-sharp-reference.ts
```

A test fails while the committed reference is out of date, so it cannot drift from the schemas unnoticed.

The CLI's tests run with the rest of the project's tests (`pnpm test`). They cover option validation, every command's flag parsing, the Sharp pipeline, model installation and the upscale pipeline. The upscale tests use a stand-in for the GPU, so they run anywhere; `upscayl-bin` itself is only exercised by real runs.

## Known limitations

- Upscayl's prepadding option (`-P`) is not available, because `opencomic-ai-bin`'s API does not pass it to the binary.
- Upscaling does not copy the source's EXIF data to the output. Sharp can only keep metadata from the image it is processing, which at that point is the model's output, so `keepExif` in `--ops` has nothing to keep.
- `--in-place` only rewrites formats Sharp can write (JPEG, PNG, WebP, GIF, AVIF, HEIF, TIFF, JPEG XL, JPEG 2000, as far as the installed build supports them); other readable formats in a folder, such as SVG or PDF, are skipped.
- The manifest written by `--manifest` records the height of the first frame for animated images, and uses `/` as the path separator on every platform.
- In the JSON Schema, the `options` field of the `toFormat` op accepts any object. The CLI still validates it against the chosen format; the format-specific ops (`jpeg`, `webp`, …) have fully typed options in the schema.
- Some invalid Sharp arguments, such as a singular `affine` matrix, are only rejected while the image is being written. Those errors name the file being processed rather than the op.
