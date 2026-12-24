# LUT lab to-do

A list of what needs doing, in build order, written on 2026-12-20 and widened on 2026-12-21 to everything a production-grade LUT lab needs. There is no version one: all of it ships together. Every item is built test first, and `tsc`, `biome check .`, Vitest and the Playwright run pass at the end of each section.

The LUT lab is where users create, edit, check and organise LUTs. It covers every page under `/luts/*`: the LUTs page and creating and editing a LUT are all part of the lab. It builds on what the [LUT to-do](lut-todo.md) already built: LUTs in the library (section 1), the LUT step (section 2) and LUT export, which bakes a document's colour steps into a LUT (section 3). Like every feature, it works the same on the website and the CLI ([CLAUDE.md](../CLAUDE.md)), and each new command is registered in `scripts/images/commands/parity.ts`.

## What it does

| Capability             | What it is                                                                                                                                                                           | Lemonify now                                                                      |
| ---------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | --------------------------------------------------------------------------------- |
| Create a LUT           | Start from an identity LUT, stack colour steps with a live preview, and save the result to the library as a LUT.                                                                     | Only by exporting a document                                                      |
| Edit a LUT             | Open any library LUT, standard or the User's own. An imported or standard LUT is the bottom LUT step, and colour steps added above it change it. Saving bakes the whole stack again. | None                                                                              |
| Grade                  | White balance, exposure, contrast, curves, wheels, changes to one colour range, split toning, black and white mix, and picking a colour on the picture and moving it.                | Negate, linear, recomb, threshold, greyscale, gamma, tint, modulate and LUT steps |
| Match a look           | Work out a LUT from a reference picture, or from a before and after pair.                                                                                                            | None                                                                              |
| Choose colour spaces   | Say which colour space a LUT expects and gives, including camera log.                                                                                                                | sRGB or linear, set on the LUT step                                               |
| Preview                | On built-in reference pictures and the User's own, several at once. The pictures are never part of the LUT.                                                                          | One sample or library picture on the LUTs page                                    |
| Compare                | A before/after split, a toggle between the saved and the edited LUT, and any two versions or LUTs side by side.                                                                      | None                                                                              |
| See where colours move | The 3D colour cube, vectorscope and waveform/RGB parade.                                                                                                                             | None                                                                              |
| Check quality          | Warnings for clipping, banding, colour folds, and detail lost in baking.                                                                                                             | None                                                                              |
| Save                   | Grid size (17³, 33³ or 65³) as in export ([LUT to-do](lut-todo.md), decision 2, what grid size the LUT uses), with a version history.                                                | Export adds a new library LUT                                                     |
| Organise               | Packs, tags, favourites, search, filters and rename.                                                                                                                                 | Categories for standard LUTs only                                                 |
| Import and export      | Single files, whole packs, and more file formats.                                                                                                                                    | `.cube` (1D or 3D) and Hald PNG, one or several files                             |

## How it works

| Part              | How                                                                                                                                                                                                                                                                                                                                                                |
| ----------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| What a lab is     | The editor for one LUT, opened at `/luts/$id` from the LUTs page or with **Edit LUT** on a LUT step. The LUT's recipe is its list of colour steps (decision 2, what is a lab session stored as?). Steps a LUT cannot hold (blur, masked steps, AI steps) are not offered.                                                                                          |
| Layout            | Reference pictures with the before/after split, the step list and the chosen step's options, the views, the warnings, and **Save LUT**.                                                                                                                                                                                                                            |
| Components        | Small parts that the page assembles, as [CLAUDE.md](../CLAUDE.md) asks. The curve editor, colour wheel, range picker, before/after split, picture grid, scopes, cube and warnings list know nothing about LUTs or the lab; what differs comes in as props or children, so documents, workflows and other tools can use them.                                       |
| Grading tools     | Ordinary Lemonify steps, registered with the other step kinds, so documents and workflows get them too, with masks there. Each gives the same colours on the server and in both browser engines.                                                                                                                                                                   |
| Baking            | The export service runs every colour of the grid through the recipe in floating point (`applyRecipe`), with the formulas the browser engines draw the preview with.                                                                                                                                                                                                |
| Saving            | **Save as new** adds a new library LUT with a copy of the recipe. **Save** replaces the LUT the lab opened, for the User's own LUTs only; standard LUTs are saved as new.                                                                                                                                                                                          |
| Steps using a LUT | Replacing a LUT re-renders and live-updates every LUT step that uses it, as editing a shader does for shader steps ([shader lab to-do](shader-lab-todo.md)).                                                                                                                                                                                                       |
| Cube view         | Draws a sample of grid points as dots moved from their input to their output colour, from the baked LUT.                                                                                                                                                                                                                                                           |
| Live updates      | Every change to a LUT, recipe, version, pack, tag or favourite is published by its service through its `ChangePublisher` ([live updates](live-updates.md)).                                                                                                                                                                                                        |
| Parity with CLI   | Creating (`lut create`), opening (`lut edit <id>`), adding and setting recipe steps, matching, checking, saving (`lut save`, with `--as-new`, grid size and format), versions, packs, tags and favourites each get a command. The page layout, split, side-by-side pictures, cube view and scopes are `screenOnly`; the numbers behind the quality checks are not. |

## Decisions

Decision 2 (what is a lab session stored as?) also settles what was decision 3 (does a saved LUT keep its recipe?): yes, by the link.

| #   | Decision                               | Status             | Rule                                                                                                                                                                                                                                                                                                                                                                             |
| --- | -------------------------------------- | ------------------ | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 1   | How is a LUT made in the lab?          | Decided 2026-12-21 | With a full set of grading steps: white balance, exposure and contrast, curves (RGB, each channel, and hue, saturation and lightness curves), shadow/midtone/highlight wheels, changes to one colour range, split toning, black and white mix, and picking a colour on the picture and moving it. The basic colour steps stay.                                                   |
| 2   | What is a lab session stored as?       | Decided 2026-12-21 | Two tables, `luts` and `lut_recipes`, linked by `lut_id`. Any LUT can have a recipe, including imported ones, and `/luts/$id` opens its editor.                                                                                                                                                                                                                                  |
| 4   | Can Save replace a LUT?                | Decided 2026-12-21 | Only the User's own LUTs, with a version history that can be restored; standard LUTs are always saved as new.                                                                                                                                                                                                                                                                    |
| 5   | Which reference pictures are built in? | Decided 2026-12-21 | A 24-patch colour checker, skin tones across the full range of complexions, grey and colour ramps and a saturated hue sweep, plus the open document's picture and any of the User's pictures, several shown at once.                                                                                                                                                             |
| 6   | Which views does the lab have?         | Decided 2026-12-21 | The 3D cube, vectorscope, waveform/RGB parade and before/after split.                                                                                                                                                                                                                                                                                                            |
| 7   | Where stored files are kept?           | Decided 2026-12-21 | LUTs and images go into R2, and both are built together.                                                                                                                                                                                                                                                                                                                         |
| 8   | Do renders and results go into R2?     | Decided 2026-12-21 | Yes, in the same change as LUTs and images.                                                                                                                                                                                                                                                                                                                                      |
| 9   | Can two LUTs hold the same colours?    | Decided 2026-12-21 | Yes, each with its own recipe.                                                                                                                                                                                                                                                                                                                                                   |
| 10  | What happens to a duplicate import?    | Decided 2026-12-21 | It is added, unless both its name and its colours match one of the User's own LUTs in the same pack. Then nothing is added and the import says it is already in the library.                                                                                                                                                                                                     |
| 11  | How precisely are LUTs worked out?     | Decided 2026-12-21 | In floating point from the grid to the saved LUT, never through 8-bit pictures.                                                                                                                                                                                                                                                                                                  |
| 12  | Which colour spaces can a LUT expect?  | Decided 2026-12-21 | Kept on the LUT, for what it expects and what it gives: sRGB, linear, Rec.709, Display P3, ACEScct and camera log (ARRI LogC3 and LogC4, Sony S-Log3, Canon Log 2 and 3, Panasonic V-Log, Nikon N-Log, Fujifilm F-Log and F-Log2, RED Log3G10). A LUT step starts from the LUT's setting and can change it. This widens LUT to-do decision 8 (which colour space a LUT expects). |
| 13  | How is a LUT matched to a look?        | Decided 2026-12-21 | Both ways: from a reference picture, by its overall colour and tone, and from a before and after pair of the same picture, which is closer. The result is a step in the recipe with a strength, so it can be adjusted.                                                                                                                                                           |
| 14  | How are LUTs organised?                | Decided 2026-12-21 | In packs, made by importing a folder or ZIP or by hand, with tags, favourites, search, filters and rename.                                                                                                                                                                                                                                                                       |
| 15  | Is a duplicate in another pack added?  | Decided 2026-12-21 | Yes: the same name and colours in a different pack is a different LUT, so nothing bought from a second vendor is skipped.                                                                                                                                                                                                                                                        |
| 16  | Do quality checks block saving?        | Decided 2026-12-21 | No. They warn, and show where the problem is, because some looks clip or fold colours on purpose.                                                                                                                                                                                                                                                                                |
| 17  | Which LUT files are read and written?  | Decided 2026-12-21 | Read and write `.cube`, including one with a 1D table before its 3D table, Hald PNG and `.3dl`, and export a pack as a ZIP. This widens LUT to-do decisions 3 (which file formats are exported) and 7 (which LUT files can be imported).                                                                                                                                         |

## Known limits

| Limit                                   | Detail                                                                                           |
| --------------------------------------- | ------------------------------------------------------------------------------------------------ |
| Baking loses detail                     | Changes sharper than the grid spacing are smoothed by interpolation; 65³ keeps the most.         |
| Imported LUTs keep no original settings | A LUT from a file can only be changed by steps above it, never by the settings it was made with. |
| Masked steps are left out               | A LUT applies to every pixel the same way, so the lab cannot offer masks or local changes.       |
| A file rarely says its colour space     | `.cube` has no field for it, so the User sets it after importing.                                |

## 1. Precision (decision 11, how precisely are LUTs worked out?)

A recipe runs in floating point from the grid to the saved LUT, and both browser engines draw one at the same precision ([layer pipeline](layer-pipeline.md#lut-steps-and-lut-export)). The page that shows the preview is section 6.

- [x] Tests first: a smooth ramp through several stacked steps bakes without the jumps 8-bit steps leave, and values below 0 or above 1 between steps are kept until the end.
- [x] Bake every colour step in floating point on the server, and keep export's results within tolerance of the picture the document draws.
- [x] Preview a recipe in the browser engines at the same precision.

## 2. Recipes (decision 2, what is a lab session stored as?)

Each User has their own recipe of a LUT, so a standard LUT can be edited by everyone. One never edited is a single LUT step naming the LUT itself. It is edited with `lut edit`, `lut undo`, `lut redo` and the `lut step` commands; the website's API client, editing state and live updates for it are built, and the page that shows it is section 6. Until packs exist (section 11), a duplicate is one with the same name and colours in the library.

- [x] Tests first: a recipe belongs to one LUT, is deleted with it, only its owner can read or change it, and editing it leaves the LUT unchanged until it is saved.
- [x] Add the `lut_recipes` table in a migration, with its steps, its revision and `lut_id`, and its DAOs.
- [x] Tests first: two LUTs with the same colours can both be in a library, and editing or deleting one leaves the other as it was (decision 9, can two LUTs hold the same colours?).
- [x] Tests first: importing adds a LUT under its own name, also when its colours match a standard LUT; a match on name and colours in the same pack adds nothing, and the website and `lut import` say so (decision 10, what happens to a duplicate import?).
- [x] Replace the `luts` rule of one LUT per owner and content hash in a migration, and stop `LutService.add` returning the standard LUT with the same colours.
- [x] Undo and live updates for recipes, sharing the code documents use.

## 3. Stored files (decisions 7, where stored files are kept?; 8, do renders and results go into R2?)

Uploaded pictures, LUTs, renders and job results are kept in R2 ([architecture](architecture.md#where-files-are-kept)). Checked on a real bucket by the end-to-end runs of 2026-12-23 and 2026-12-24, `e2e/r2.spec.ts` included.

- [x] Tests first: staging, committing, discarding, opening, removing, listing and clearing stale uploads.
- [x] Build the R2 store behind the `SourceStore` interface and use it for uploaded pictures and LUTs in the same change.
- [x] Fetch a file from R2 to a local copy wherever code needs a path: the image engines read from `pathOf`, which waits for the download.
- [x] Keep the shipped standard LUTs working through `StandardLutStore`.
- [x] Add the R2 settings to the configuration and document them in [architecture](architecture.md).
- [x] Move renders and job results into R2 in the same change, tests first.

## 4. Grading steps (decision 1, how is a LUT made in the lab?)

Each step is tested first: the same colours on the server and in both browser engines, exact at its neutral setting, one change that undo takes back, and baked into a LUT when it has no mask. Each gets its options on the website and its CLI command together.

- [ ] White balance: temperature and tint, and picking a neutral grey on the picture.
- [ ] Exposure and contrast, with contrast's pivot, highlights, shadows, whites and blacks worked out from each pixel's own colour.
- [ ] Curves: RGB, each channel, and hue, saturation and lightness curves.
- [ ] Shadow, midtone and highlight wheels, with an overall offset.
- [ ] Changes to one colour range, chosen by hue, saturation and lightness with soft edges.
- [ ] Split toning, saturation and vibrance.
- [ ] Black and white mix by colour.
- [ ] Pick a colour on the picture and move it, with how far the change spreads to nearby colours.
- [ ] Add the new steps to the ones `lut-export-steps.ts` lets into a LUT.

## 5. Colour spaces (decision 12, which colour spaces can a LUT expect?)

- [ ] Tests first: each colour space converts to linear and back within tolerance and matches its maker's published values.
- [ ] Keep what a LUT expects and gives on the LUT, in a migration, set when importing or later, with standard LUTs as sRGB.
- [ ] Use both in the LUT step, on the server and in both browser engines, and show them on the LUTs page.
- [ ] Preview a log LUT properly on an ordinary picture by converting the picture to that log first.

## 6. The editor (decisions 2, what is a lab session stored as?; 5, which reference pictures are built in?)

- [ ] Tests first: `/luts/$id` opens a LUT's recipe, a LUT of another User is not found, and leaving with unsaved changes loses nothing, since the recipe is kept as it is edited.
- [ ] The page, assembled from the document editor's own step list and options parts and from new parts that can each be used outside the lab.
- [ ] Tests first: each new part works on its own, with a caller that is not the LUT lab.
- [ ] Make and ship the reference pictures.
- [ ] Several pictures at once, each redrawn live as a step changes.
- [ ] Before/after split, saved/edited toggle, and two versions or LUTs side by side.
- [ ] Link a recipe listed under "Used by" to its editor, and leave the page with a notice when its LUT is deleted elsewhere.
- [ ] Create on the LUTs page and **Edit LUT** on the LUT step.
- [ ] Keyboard control and labels throughout, to WCAG 2.1 AA, and screenshots checked in both themes.

## 7. Views (decision 6, which views does the lab have?)

- [ ] Tests first: each view's numbers are right for pictures and LUTs with known answers.
- [ ] Vectorscope with a skin-tone line, and waveform/RGB parade, for the chosen reference picture, before and after.
- [ ] The 3D cube, turned and zoomed by pointer and keyboard, with a text summary for screen readers.
- [ ] Pointing at the picture marks that colour in every view.

## 8. Quality checks (decision 16, do quality checks block saving?)

- [ ] Tests first: a LUT made with each fault is reported and a clean one is not.
- [ ] Clipping, banding, colour folds, uneven greys, and how far the baked LUT is from its recipe at each grid size.
- [ ] Show where each problem is on the picture and in the cube, and suggest a larger grid when that fixes it.
- [ ] The same report from the CLI, for any library LUT.

## 9. Matching (decision 13, how is a LUT matched to a look?)

- [ ] Tests first: matching a picture to itself changes nothing, and a before and after pair made with a known LUT gives that LUT back within tolerance.
- [ ] Match from a reference picture, and from a before and after pair, refusing a pair that does not line up with a plain message.
- [ ] Fill in the colours the pictures do not hold smoothly, and say how much of the cube was measured.

## 10. Saving and versions (decision 4, can Save replace a LUT?)

- [ ] Tests first: **Save** keeps the version before it with its recipe, restoring one is itself a new version, and a standard LUT can only be saved as new.
- [ ] Tests first: saving a LUT whose recipe starts from the LUT itself bakes the LUT once, not twice: the version before it is kept as the recipe's starting LUT, so the saved colours are what the lab showed.
- [ ] Say which documents and workflows will change before **Save** replaces a LUT they use, then re-render and live-update them.
- [ ] Keep a version's file while any version uses it, and include versions in `sweepOrphans`.

## 11. Files and packs (decisions 14, how are LUTs organised?; 15, is a duplicate in another pack added?; 17, which LUT files are read and written?)

- [ ] Tests first: each format read and written gives the same LUT back, and a bad file in a pack is reported without stopping the rest.
- [ ] Read and write `.3dl`, and a `.cube` with a 1D table before its 3D table.
- [ ] Import a folder or ZIP as a pack, with limits on its unpacked size and number of files, and export a pack as a ZIP.
- [ ] Packs, tags, favourites, search, filters by colour space and pack, and rename on the LUTs page.
- [ ] The LUT picker in the LUT step's options finds LUTs the same way.

## 12. Docs

- [ ] `schema`, the [CLI reference](../doc/cli.md), the [glossary](glossary.md), [layer pipeline](layer-pipeline.md), [live updates](live-updates.md) and the [document file format](document-file-format.md).
- [ ] The LUT to-do's decisions 8 (which colour space a LUT expects), 3 (which file formats are exported) and 7 (which LUT files can be imported), updated to match decisions 12 (which colour spaces can a LUT expect?) and 17 (which LUT files are read and written?).
