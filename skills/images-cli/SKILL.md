---

name: images-cli
description: Process images with the `lemonify` CLI, which runs Sharp (resize, crop, convert, compress, responsive width variants, watermark, metadata, every Sharp operation) and Upscayl AI upscaling on the GPU. Use when asked to resize, convert, compress, optimise, crop, watermark, inspect, upscale, denoise, descreen or de-JPEG images, or to generate responsive images, srcset variants or an image manifest.
---

# Images CLI

`lemonify <command>` is the single image tool. Every command takes a JSON job, prints JSON, and reports errors as JSON, so drive it through those interfaces rather than parsing human-readable output. The full guide is `doc/cli.md` in the lemonify repository, and every sharp field, op and option is listed in `doc/cli-sharp-reference.md` there; `dirname "$(readlink -f "$(command -v lemonify)")"` prints the repository root.

## Rules

1. Run it as `lemonify …` from any folder; it is on the PATH. Relative paths resolve from your current folder; use absolute paths when in doubt.
2. Add `--json` to every call. A success prints `{"command": "<name>", "result": …}` on stdout. A failure prints `{"error": {"type", "message", "issues"?, "usage"?}}` on stderr and exits with 1.
3. Write the job to a JSON file and pass `--job @file.json`; use the scratchpad or system temp folder, not the repository. Inline JSON in a shell argument breaks on quoting. `--job` must be the only argument besides `--json` and `--progress`, and takes the same fields as the schema; the CLI flags are only shorthands for them.
4. Look up fields instead of guessing: `lemonify schema sharp` (or `upscale`, `info`, `models`) prints the JSON Schema. Unknown keys are rejected, never ignored.
5. Do a dry run before anything that writes into a folder, overwrites files or uses `inPlace`. Set `"dryRun": true` in the job (the `--dry-run` flag cannot be combined with `--job`). A dry run makes every check a real run makes and returns `{dryRun, reads, writes}`; each write has `file`, `source`, `kind` and `exists`. Show the user any `exists: true` writes before you run the job for real.
6. `inPlace` overwrites originals and cannot be undone. Use it only when the user asked to modify the files themselves; otherwise write to an `output` folder.

## Commands

| Command   | Use it to                                                                |
| --------- | ------------------------------------------------------------------------ |
| `sharp`   | Run any Sharp pipeline: convert, resize, crop, compress, variants, …     |
| `info`    | Read size, format, colour space, metadata; `stats` adds pixel statistics |
| `upscale` | Enlarge or restore images with an AI model on the GPU                    |
| `models`  | List upscale models and whether they are installed; install them         |
| `formats` | List the formats this Sharp build reads and writes                       |
| `schema`  | Print a command's JSON Schema                                            |

The stateful commands below (`source`, `document`, `export`, `workflow`, `result`, `job`, `worker`, `keys`, `api-key`, `agent`, `webhook`, `activity`, `user list`) act as a user on the app's own database; use them for editable documents with undo, reusable workflows and kept results. Use `sharp` and `upscale` for one-off work on paths.

## Sharp jobs

A job is `{ input, output | inPlace, ops, variants?, formatOptions?, options?, settings?, recursive? }`. `input` is a file, a folder, or (with `options.join`) several files; leave it out when `options.create` or `options.text` generates the image. Each op is `{ "op": "<Sharp method>", …arguments }`.

Sharp semantics that cause wrong results if you assume otherwise:

- **Ops are not run as a script, one after another.** Sharp applies them in its own fixed pipeline order. Only the relative order of `rotate`, `extract` and `resize` matters.
- **A repeated op replaces the earlier one.** To resize, sharpen and resize again, run two jobs.
- **The output format** comes from the last format op (`jpeg`, `png`, `webp`, `avif`, `gif`, `tiff`, `heif`, `jxl`, `jp2`, `raw`, `toFormat`, `tile`), otherwise from the output file's extension. A folder input keeps each file's name and swaps the extension to match the format.
- **`variants.widths`** writes `<name>-<width>.<ext>` per width into the `output` folder. It resizes after all other ops and never enlarges.
- **`formatOptions`** sets encoder options per format (`{"jpeg": {...}, "png": {...}}`) for mixed folders. A format op's own fields win over it.
- **`inPlace` keeps each file's format.** A format op that would change it fails with `InPlaceFormatError`. `ifSmaller` keeps a file unless the result is smaller.
- **Metadata (EXIF, ICC, XMP) is stripped** unless an op keeps it (`keepMetadata`, `keepExif`, `keepIccProfile`, …).
- **AVIF output reports its format as `heif`.** That is expected.

### Recipes

Resize and convert one image, cropping to the most interesting area:

```json
{
  "input": "photo.jpg",
  "output": "photo-800.webp",
  "ops": [
    { "op": "autoOrient" },
    {
      "op": "resize",
      "width": 800,
      "height": 800,
      "fit": "cover",
      "position": "attention"
    },
    { "op": "webp", "quality": 80 }
  ]
}
```

Responsive variants of a folder with a manifest for `srcset`:

```json
{
  "input": "photos",
  "output": "public/photos",
  "recursive": true,
  "variants": {
    "widths": [480, 768, 1280, 1920],
    "manifest": "public/photos/manifest.json"
  },
  "ops": [{ "op": "autoOrient" }, { "op": "webp", "quality": 78 }]
}
```

Compress a folder in place, capping the width at 2560 px:

```json
{
  "input": "public/photos",
  "inPlace": "ifSmaller",
  "recursive": true,
  "ops": [
    { "op": "autoOrient" },
    { "op": "resize", "width": 2560, "withoutEnlargement": true }
  ],
  "formatOptions": {
    "jpeg": { "quality": 78, "mozjpeg": true },
    "png": { "quality": 85, "palette": true, "compressionLevel": 9 },
    "webp": { "quality": 78 },
    "avif": { "quality": 50 }
  }
}
```

Watermark and keep the EXIF data:

```json
{
  "input": "photo.jpg",
  "output": "stamped.jpg",
  "ops": [
    {
      "op": "composite",
      "images": [{ "input": "logo.png", "gravity": "southeast" }]
    },
    { "op": "keepExif" },
    { "op": "jpeg", "quality": 85, "mozjpeg": true }
  ]
}
```

## Stateful commands

These take flags (or `--job`), act as `--user <name>` (default: `LEMONIFY_USER`, or the only user) and print JSON with `--json`. `--help` on any command lists its options. Ids come from the previous command's output.

| Command                                                                                                                                                                          | Use it to                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                           |
| -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `source add <path>`, `source list`, `source usage <id>`, `source delete <id> [<id>…]`                                                                                            | Upload an image (the same image gives the same source), list sources, list the documents and workflows that use one, delete those nothing uses (each refusal is reported with its reason; the exit code is the first refusal's: 3 not found, 4 in use)                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                              |
| `document create (<sourceId>                                                                                                                                                     | --width <px> --height <px> [--background <colour>]) [--name]`, `document list`, `show <id>`, `delete <id>`                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                          | Make an editable pipeline: from a source (a canvas the size of the image, one layer holding it) or from a blank canvas you size; `show` prints canvas, steps, revision, `canUndo` and `canRedo` |
| `document canvas <id> [--width <px>] [--height <px>] [--background <colour>]`                                                                                                    | Change the canvas the steps are drawn on (what you leave out stays); one undoable edit, and the steps are not changed                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                               |
| `document step add <id> --op <name> --options <json> [--blend <json>]`, `--ai upscale --settings <json>` or `--pixel-layer [--source <id>] [--settings <json>]`                  | Add a Sharp, AI or pixel layer step (`--index` to place it). A pixel layer without `--source` is empty: it keeps its settings and draws nothing until it has an image. A document has a canvas of its own and every layer is drawn on it with `opacity`, `blend`, `fit`, `scale`, `rotation`, `anchor`, `x`, `y`; `boolean` and `joinChannel` name their own image; `--into <stepId>` puts the step inside a group or an embedded document layer, at any depth (`--index` then counts inside it)                                                                                                                                                                                                                                                                                                                    |
| `ai tools`, `ai catalogue <tool>`                                                                                                                                                | List the AI tools a step can run, and a tool's models with the one a new step starts with (`*`); use them to fill `--ai <tool> --settings <json>`                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                   |
| `document step remove\|move\|set\|enable\|disable\|rename <id> <stepId> ...`                                                                                                     | Edit a step (`rename` takes a name, or none to clear it; `move` takes the new position, and `--into <stepId>` to move a step into a group or an embedded document layer (without it the step goes to the top level); `set` takes `--options`, `--blend` (mode and opacity of a filter or colour step; `{}` removes it), `--settings` (AI step, layer, or the placement of an embedded document layer), `--source <id>` (give a layer an image, or fill an empty one), `--clear-source` (empty a layer; not with `--source`) or `--embedded-document on\|off` (a group becomes an embedded document layer: a document inside this one, on a canvas like its parent's, whose steps act on it only, placed on the canvas like a layer; off makes it a group again, refused while it holds an embedded document layer)  |
| `document step add <id> --document-layer <documentId> [--settings <json>]` or `--workflow-layer <workflowId> [--source <id>] [--settings <json>]`                                | Add a layer that draws another of your documents as it is now, at its own canvas size, or one of your workflows on `--source` (its input slot; none: without an input), at the size its canvas size mode gives. Placed like a pixel layer. Never edited in place: change the document or workflow itself, and every picture that uses it changes. A layer may not lead back to the item holding it, the whole tree goes at most 8 levels, and an item a layer uses cannot be deleted (the error names who uses it). `document step set --source`/`--clear-source` changes a workflow layer's image                                                                                                                                                                                                                  |
| `document step convert <id> <stepId> --to embedded-document`                                                                                                                     | Turn a document layer or workflow layer into an embedded document layer holding a copy of what it uses, as it is now, so this one place can change on its own; keeps its name, switch and placement. It then draws on the parent's canvas size. One undoable change                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                 |
| `document step add <id> --workflow <workflowId> [--source <id>]`                                                                                                                 | Insert a copy of a workflow as an embedded document layer named after it, with `--source` in its input slot (none: empty); not tied to the workflow afterwards                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                      |
| `workflow create [<name>] --from-document <id> [--group <stepId>] --images keep\|remove\|remove-input`                                                                           | Make a workflow from a document, or from one group, embedded document layer, document layer or workflow layer of it. `remove` makes every pixel layer's image an input, `remove-input` only the first one's; the canvas is the document's, fixed. Name: the source's, made unique                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                   |
| `document create [<name>] --from-workflow <id> [--group <stepId>] [--width <px> --height <px>]`                                                                                  | Make a document from a workflow (or a container or used layer of it): its input slot becomes a pixel layer with the last input image. A workflow that matches each input image needs `--width`/`--height` when it has no input image                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                |
| `document step reset <id> <stepId>`                                                                                                                                              | Put a step back as a new one of its kind starts, as one undoable change: a Sharp step's starting options with no blend (a resize gets the size of the picture it acts on), an AI step's catalogue settings, or a layer's (or embedded document layer's) default placement, keeping its image, name and whether it is on                                                                                                                                                                                                                                                                                                                                                                                                                                                                                             |
| `document step group <id> <stepId,stepId...> [--name <name>]`, `document step ungroup <id> <stepId>`                                                                             | Put steps that are next to each other in one list in a group (a named, switchable folder of steps; groups nest, at most 8 levels counting embedded document layers, and never hold an embedded document layer; the group's id is on the new step in `document show`), or take a group or embedded document layer apart. A container off turns off all its steps. Undo restores either                                                                                                                                                                                                                                                                                                                                                                                                                               |
| `document preview <id> --out <path> [--original] [--before-step <stepId>] [--region x,y,w,h \| --crop x,y,w,h] [--width <px> \| --scale <n>] [--grid <n>]`                       | Write the picture the editor's canvas shows (`.webp`, `.png` or `.jpg` by extension, a folder uses the document's name). `--before-step` writes the picture that step acts on: the numbers of `extract` (left, top, width, height) are in the pixels of that picture, and the result's `size` is its width and height in its own pixels whatever size the file is. The result also lists AI steps still waiting and steps left out. Every command that edits a document takes `--preview <path>` to write the picture after the change                                                                                                                                                                                                                                                                              |
| `document undo <id>`, `document redo <id>`                                                                                                                                       | Step through the change history                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                     |
| `export <documentId> --out <path> [--format --options --metadata --width]`                                                                                                       | Render at full size and write the image; AI steps must already have results                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                         |
| `export formats`                                                                                                                                                                 | List the formats `export --format` can write on this machine, as the export picker offers them                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                      |
| `document export <id> --out <path>`                                                                                                                                              | Write the document itself (pipeline, images it uses, AI results already made, and every document and workflow its layers use, however deep) to a `.lemon` file; `--out` may be a folder. Not the finished image: use `export` for that                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                              |
| `document import <file>`                                                                                                                                                         | Make a new document from a `.lemon` file, keeping its images and AI results as yours; nothing runs again                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                            |
| `workflow create <name> [--canvas-size match-input\|fixed] [--width <px> --height <px> --background <c>] [--sources a,b] [--steps <json>] [--output <json>] [--pipeline <json>]` | Save a workflow: a pipeline like a document's, with a canvas that takes each source's size (`--canvas-size match-input`, the default) or keeps its own (`fixed`, 1920x1080 unless you size it; `--width`/`--height` make it fixed) and one empty pixel layer, its input slot: each source is drawn in the first pixel layer that is on, then `--steps`: `[{"op":"resize","options":{"width":800}},{"tool":"upscale","settings":{…}}]`; `--pipeline` is the whole `{canvas, steps}` (pixel layers, groups, embedded document layers) and replaces `--steps` and the canvas flags; `--output` is `{format, options, keepMetadata, widths, suffix}`; `--sources` adds source ids; `workflow update` takes the same flags, plus `--without a,b` to take sources out. Composite is not a workflow step: use pixel layers |
| `workflow run <id> [--sources a,b] --follow --out <folder> [--existing skip\|overwrite\|number] [--manifest]`                                                                    | Run on every source, or on the sources `--sources` chooses, and write the images (without `--follow` the run is only queued). Each source goes in the first empty pixel layer that is on, on a canvas of the source's own size (the workflow's background kept) or the workflow's fixed canvas, as its canvas size says                                                                                                                                                                                                                                                                                                                                                                                                                                                                                             |
| `workflow preview <id> --out <path> [--node <stepId\|canvas\|inputs\|output>] [--region x,y,w,h] [--width <px>]`                                                                 | Write the large picture the workflow page shows beside the diagram for a node (the output by default): the last source through the steps up to the node, AI steps left out. The result's `size` is the picture's own size                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                           |
| `workflow rename <id> <name>`, `workflow undo <id>`, `workflow redo <id>`                                                                                                        | Rename a workflow (not an edit), or undo or redo the last change in its Edit history (`workflow update` is one change); prints the workflow with `canUndo` and `canRedo`                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                            |
| `workflow runs`, `workflow cancel <runId>`, `workflow results <runId> --out <folder>` (or `--zip <file>`), `workflow run delete <runId>`                                         | Follow, cancel, fetch or delete runs                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                |
| `result list`, `show <id>`, `delete <id>`, `save <id> --out <path>`, `clear-unused <documentId>`                                                                                 | Manage kept images (AI step outputs, exports, run images)                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                           |
| `job list`, `job show <id>`, `job cancel <id>`                                                                                                                                   | Inspect or cancel queued work                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                       |
| `api-key create <name> [--access read\|full]`, `api-key list`, `api-key cancel <keyId>`                                                                                          | Manage the keys apps on other machines use the website's API with. Make or cancel one only when the person asks, and give the key to nobody else: it is printed once                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                |
| `agent list`, `agent approve <address> [--access read\|full]`, `agent remove <agentId>`                                                                                          | Manage the AI agents that may act for the person over MCP. Approve or remove one only when the person asks                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                          |
| `webhook create <url> [--event job.finished\|run.finished]...`, `webhook list`, `webhook test`, `deliveries`, `turn-on` and `remove <webhookId>`                                 | Have an app told when an export, AI step or workflow run ends. Make or remove one only when the person asks: it sends word of their work to that address. The secret is printed once; give it to nobody else                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                        |
| `activity list`                                                                                                                                                                  | List what was done with the account: sign-ins, keys, agents and webhooks, and deletions of several things at once                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                   |
| `api document`                                                                                                                                                                   | Print the website's API as an OpenAPI document, to write an app or script that uses it                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                              |
| `worker`                                                                                                                                                                         | Take queued jobs until Ctrl-C (only needed for work queued without `--follow`)                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                      |

Commands that wait (`export`, `workflow run --follow`) do the work themselves, so no server is needed. AI steps need the GPU. `error.type` is `validation`, `not-found`, `conflict`, `limit`, `job-failed` or `unavailable` for these commands (exit codes 2, 3, 4, 5, 6 and 7); `unavailable` means the Postgres server in the `POSTGRES_` settings could not be reached, so start it (`docker compose up -d`) and retry. Another user's data reports `not-found`. A `conflict` on a document means it changed since you read it; run `document show` and retry.

## Painting

Painting goes on a document's pixel layer as strokes, each one undoable change; the layer's image itself is never changed. The loop is: find where to paint, take colours from the picture, paint, look at the detail, check, and undo what is wrong.

1. **Where to paint.** `document show` gives the canvas size and the pixel layer's step id. Strokes and shapes are in the layer's own coordinates, which are the canvas's pixels while the layer is at scale 100, unturned and not moved. For any other layer, `document step coordinates` prints `canvasCorners`: the canvas's four corners in the layer's own coordinates, clockwise from the top left, so a canvas point's place between the canvas's corners is its place between those.
2. **Colours.** `document sample` gives the colour the canvas shows at a canvas point, as `#rrggbb` (`null` where it is transparent), the same colour the website's eyedropper takes.
3. **Strokes and shapes.** Write them to a JSON file. `--shape` makes the stroke from a shape in the core: a filled `rectangle`, `ellipse` or closed `polyline` with `"tool": "fill"`, or any shape's outline drawn with a brush tool (`paint`, `eraser`, `smudge`, `clone`, `heal`). `--strokes` takes hand-made points instead: `[[x, y, pressure], ...]`. It also takes a `gradient` (`type` linear or radial, `from`, `to`, colour `stops`, `opacity`) over the whole layer, and a paint `bucket` (`colour`, `opacity`, `at`, `tolerance` 0 to 255, `contiguous`), whose area the core finds from the layer's own pixels. `lemonify schema "document step paint"` has every field.
4. **Paint and look in one command.** `--preview` writes the picture afterwards; `--preview-crop x,y,w,h` (the picture's own pixels, the canvas's for the whole document), `--preview-scale <n>` (pixels kept sharp) and `--preview-grid <n>` (labelled lines every n pixels, on the file only) show the detail.
5. **Check and fix.** Sample where the stroke should be, or read the grid off the preview. `document undo` takes back the last stroke; `document step clear-painting` takes back the whole painting.

```bash
lemonify document show "$DOC" --json
lemonify document step coordinates "$DOC" "$LAYER" --json
lemonify document sample "$DOC" --at 100,60 --json
lemonify document step paint "$DOC" "$LAYER" --shape @shapes.json --preview /tmp/look.png --preview-crop 40,20,120,80 --preview-scale 2 --preview-grid 20 --json
lemonify document sample "$DOC" --at 100,60 --json
lemonify document undo "$DOC" --json
```

`shapes.json`, a filled ellipse and a black line:

```json
[
  {
    "tool": "fill",
    "colour": "#3366cc",
    "opacity": 100,
    "shape": { "kind": "ellipse", "centre": [100, 60], "radii": [40, 25] }
  },
  {
    "tool": "paint",
    "colour": "#000000",
    "brush": {
      "size": 4,
      "hardness": 100,
      "opacity": 100,
      "flow": 100,
      "spacing": 10
    },
    "shape": { "kind": "line", "from": [20, 20], "to": [180, 20] }
  }
]
```

Shapes are `{"kind": "line", "from", "to"}`, `{"kind": "polyline", "points", "closed"}`, `{"kind": "rectangle", "from", "to"}` (opposite corners), `{"kind": "ellipse", "centre", "radii"}` and `{"kind": "curve", "from", "control1", "control2", "to"}`. Every stroke is checked before any is painted, and a mistake names its field, such as `shape.0.shape`.

## Upscaling

`{ "source", "destination", "model"? | "customModel"?, "scale"?, "noise"?, "iterations"?, "ops"?, "recursive"? }`. Upscayl only runs the model; the Sharp `ops` decide the final format, size and metadata, exactly as in a sharp job.

- **It needs a Vulkan GPU.** Sandboxes and containers usually have none, and the run then fails with `UpscaleEngineError: … Invalid GPU Device`. If that happens, give the user the exact command to run in their own terminal instead of retrying.
- **A dry run needs no GPU and downloads nothing.** It reports the model, scale, `modelStatus` (`installed`, `partial`, `missing` or `custom`) and each output's `upscaledWidth`/`upscaledHeight` before the ops.
- **Progress:** `--progress` writes `{"event":"progress","fraction":0.42}` lines to stderr while an upscale runs (0 to 1 across all images and passes). Other commands ignore it.
- **Missing models download automatically** (1–100 MB each, checksummed). Run `lemonify models --json` to list them.
- **Model choice:**
  - `4x_NMKD-Siax_200k` (the default) or `upscayl-standard-4x` for photos;
  - `realcugan` or `realesrgan-x4plus-anime` for anime and illustration;
  - `opencomic-ai-upscale-balanced-v3` for comics;
  - `RealESRGAN_General_x4_v3` when speed matters;
  - `1x_NMKD-Jaywreck3-Lite_320k` or the `artifact-removal` category to repair JPEG damage at the same size;
  - the `descreen` category for scanned print.
- **Your own ncnn model** goes in `customModel` instead of `model`: `{ "directory", "name", "scale" }`, where `directory` holds `<name>.param` and `<name>.bin` and `scale` is the model's native factor (1–16). Setting both `model` and `customModel` is an error, and `name` must not match a catalogue model. Custom models are not checksummed, and a dry run reports `modelStatus: "custom"` without checking the files.
- **Licences differ by model**, and some community models are non-commercial. Mention this when the output is for commercial use; `doc/cli.md` has the details.

```json
{
  "source": "small.jpg",
  "destination": "upscaled",
  "scale": 4,
  "ops": [{ "op": "resize", "width": 2000 }, { "op": "avif", "quality": 60 }]
}
```

## Errors

| `error.type`                                                   | What to do                                                                                    |
| -------------------------------------------------------------- | --------------------------------------------------------------------------------------------- |
| `ImageOptionsError`                                            | Fix the fields named in `issues` (each line starts with the field path) and retry             |
| `CliUsageError`                                                | Fix the command line; `usage` holds the command's help                                        |
| `ImageSourceError`                                             | The input is missing or not a readable image; check the path and `lemonify formats`           |
| `OutputCollisionError`                                         | Two sources map to one output name; process them separately or rename one                     |
| `SharpTargetError`, `UpscaleTargetError`, `InPlaceFormatError` | The output would overwrite its source or change a file's format in place; pick another output |
| `SharpOperationError`                                          | Sharp rejected an op (`ops[i] (name)` in the message) or failed on a file                     |
| `ModelDownloadError`, `ModelChecksumError`                     | Retry once; if it persists, report it and do not work around the checksum                     |
| `UpscaleEngineError`                                           | Usually no GPU; hand the command to the user                                                  |
