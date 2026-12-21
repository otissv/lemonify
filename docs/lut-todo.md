# LUT to-do

A list of what needs doing, in build order, not a plan. A **LUT** (lookup table) maps each input colour to an output colour, sampled on a grid of the colour cube and interpolated between grid points. Exporting a LUT bakes a document's colour steps into a file that other apps (Resolve, Premiere, Photoshop, OBS, darktable, RawTherapee, GIMP, ImageMagick) or a Lemonify LUT layer can apply to another image. Every item is built test first, and `tsc`, `biome check .`, Vitest and the Playwright run pass at the end of each section. Every new behaviour gets its website control and its CLI command in the same change, registered in `scripts/images/commands/parity.ts`.

## Decisions

| #   | Decision                             | Status             | Rule                                                                                                                                                                                                                                                                                                    |
| --- | ------------------------------------ | ------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 1   | Which steps go into the exported LUT | Decided 2026-12-12 | Every colour step without a mask, in pipeline order. Steps a LUT cannot hold (blur, depth focus, masked steps, sky selection, AI steps) are left out and listed in the export result, on the website and the CLI.                                                                                       |
| 2   | What grid size the LUT uses          | Decided 2026-12-12 | 33³ by default, with a choice of 17³, 33³ or 65³ on the website and the CLI.                                                                                                                                                                                                                            |
| 3   | Which file formats are exported      | Decided 2026-12-12 | `.cube` and Hald PNG.                                                                                                                                                                                                                                                                                   |
| 4   | Where the exported LUT goes          | Decided 2026-12-12 | Downloaded on the website or written to a path on the CLI, and also saved to the library so a LUT layer can pick it.                                                                                                                                                                                    |
| 5   | Effect step or layer                 | Decided 2026-12-12 | The LUT is an effect step, added from the Tools panel and the **Edit** menu, with a mask, opacity and blend like other effect steps. Its opacity blends from the picture before the step to the LUT result. The lookup is tetrahedral and uses the same code on the server and in both browser engines. |
| 6   | Where a LUT step gets its LUT        | Decided 2026-12-12 | From the library only; importing a file adds it to the library first, on the website and the CLI. LUTs are not shown with the images, nor in the library dialog (`ImageLibraryDialog`); they have their own page (decision 10). The step's picture is not added to the library.                         |
| 7   | Which LUT files can be imported      | Decided 2026-12-12 | `.cube` (1D and 3D) and Hald PNG.                                                                                                                                                                                                                                                                       |
| 8   | Which colour space a LUT expects     | Decided 2026-12-12 | An input setting on the step: sRGB by default, or linear.                                                                                                                                                                                                                                               |
| 9   | How the Library pictures each LUT    | Decided 2026-12-20 | In the browser, in a worker: one picture is read once and shown through each LUT as its tile scrolls into view, with the same tetrahedral lookup the server uses. The picture is the sample shipped with the app until another is chosen from the library; the server makes no pictures of LUTs.        |
| 10  | Where LUTs are looked after          | Decided 2026-12-21 | On their own **LUTs** page at `/luts`, not a tab of the Library page. It is reached from the home page's Start list and a `view.luts` action in the **View** menu, everywhere, on Alt+Shift+L.                                                                                                          |

## 1. LUTs in the library

- [x] Tests first: importing a `.cube` file (1D or 3D) or a Hald PNG checks its size, domain and number of values and adds it to the library as a LUT; a bad file is refused with a plain message; LUTs are listed in a **LUTs** tab on the Library page, not in the **Images** tab, and never in `ImageLibraryDialog` (decisions 6 and 7).
- [x] Core: shared parsing for `.cube` and Hald PNG, the LUT kept in the library with its service, a migration, and a library change published on import and delete ([live updates](live-updates.md)).
- [x] Website: the **LUTs** tab on the Library page, with import, delete and "Used by", built from the shared library parts.
- [x] Website: the LUTs move to their own **LUTs** page at `/luts`, reached from the home page, the **View** menu and Alt+Shift+L, and the Library page loses its tabs (decision 10).
- [x] Website: each LUT tile is drawn in the browser on a picture the person can change (decision 9), and the server no longer makes a picture of a LUT.
- [x] CLI: commands to import, list and delete LUTs, the service methods in `parity.ts`, and `schema`.
- [x] The [library page to-do](library-page-todo.md), the glossary, the [CLI reference](../doc/cli.md) and the [document file format](document-file-format.md).

## 2. LUT step

- [x] Tests first: a LUT step changes the picture before it by its LUT, the same on the server and in both browser engines within the parity tolerance; its opacity blends from the picture before the step to the LUT result; its input setting (sRGB or linear) converts the picture before the lookup and back after it; a mask limits where it shows; changing its settings is one change that undo takes back (decisions 5, 6 and 8).
- [x] The step kind in `src/features/pipeline/layer-kinds`, reading its LUT from the library, with one shared tetrahedral lookup: on raw float pixels on the server, and a table texture of the LUT’s float values in both browser engines.
- [x] Website: added from the Tools panel and the **Edit** menu, in documents and workflows; its options pick a LUT from the library and set opacity, blend and input.
- [x] CLI: adding and setting the step, the `DocumentChange` kinds in `parity.ts`, and `schema`.
- [x] [Layer pipeline](layer-pipeline.md), the glossary, the [CLI reference](../doc/cli.md) and the [document file format](document-file-format.md).

## 3. LUT export

- [x] Tests first: a document with no colour steps exports an identity LUT; at every grid point the exported LUT gives the colour the document's colour steps give; steps a LUT cannot hold are left out and listed in the result; the grid is 33³ by default, or 17³ or 65³; it writes `.cube` and Hald PNG; the LUT is saved to the library (decisions 1 to 4).
- [x] Core: an export service that runs the identity grid through the document's colour steps without a mask, in pipeline order, with the same pipeline code that draws the picture, and writes both formats.
- [x] Website: an export control with grid size and format that downloads the file and saves the LUT to the library.
- [x] CLI: an export command with grid size, format and output path, the service method in `parity.ts`, and `schema`.
- [x] [Layer pipeline](layer-pipeline.md), the glossary and the [CLI reference](../doc/cli.md).
