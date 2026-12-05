# Agent painting to-do

A list of what needs doing, in build order, not a plan. The CLI can already paint (`document step paint`, `document step clear-painting`, `document undo`, `--preview`; see the [painting to-do](painting-todo.md)), but an agent has to write every point by hand, cannot tell where a moved, scaled or turned layer's coordinates lie, cannot sample a colour, and can only check its work in a full-size preview. This adds what an agent needs to paint well. Clone and heal stay in section 5 of the painting to-do. Every item is built test first, and `tsc`, `biome check .`, Vitest and the Playwright run pass at the end of each section. Every new behaviour gets its website control and its CLI command in the same change, registered in `scripts/images/commands/parity.ts`; the conversion between canvas and layer coordinates stays in the core (`src/features/painting/layer-space.ts`), and neither front door works it out itself.

## Decisions

Proposed on 2026-12-04; all open.

| #   | Decision                          | Status | Proposal (recommended first)                                                                                                                                                                                                 |
| --- | --------------------------------- | ------ | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 1   | How the CLI reports coordinates   | Decided 2026-12-05: first proposal | A new `document step coordinates <documentId> <stepId>` printing the canvas size, the layer's placement (offset, scale, rotation), its corners on the canvas and the canvas's corners in layer coordinates. Or: add the same to the existing step output. |
| 2   | Where the cursor coordinates come from | Decided 2026-12-05: first proposal | Split in two, neither tied to a UI element: the canvas-to-layer conversion stays in the core (`src/features/painting/layer-space.ts`), shared with the CLI coordinates command; the cursor's canvas position lives in one client store in `src/store/`, published once by the canvas from the pointer, zoom and pan, and read by the layer readout, grids, rulers and other tools, which ask `layer-space.ts` for layer coordinates. The cursor stays out of the core and out of `ChangePublisher`, since it depends on screen-only zoom and pan and is not saved in the document. Or: computed inside the one UI element that shows them. |
| 3   | Where shapes are made             | Open   | In the core, as stroke builders that turn a shape into points, used by a `--shape` option on `document step paint` and by shape tools on the website. Or: CLI only, which breaks the parity rule.                            |
| 4   | First shapes                      | Open   | Line, polyline, rectangle, ellipse and Bézier curve, each as an outline stroke. Or: the same plus filled shapes, which need a fill stroke kind in the stroke schema.                                                         |
| 5   | What the colour sampler reads     | Open   | The canvas as shown, as the eyedropper does (painting to-do decision 18): `document sample <documentId> --at x,y` in canvas coordinates. Or: the selected layer's own pixels only.                                             |
| 6   | Checking details in the preview   | Open   | `--preview-crop x,y,w,h` and `--preview-scale` on every command with `--preview`, plus `--preview-grid <spacing>` drawing a labelled coordinate grid on the preview picture only. Or: crop and scale only, no grid.          |
| 7   | Where the website shows them      | Deferred 2026-12-05: until more tools use the coordinates | A readout under the canvas: cursor position in canvas and layer coordinates, canvas size and the selected layer's placement. Or: in the **Tool options** tab, only while a layer tool is selected. |

## 1. Coordinates

- [ ] Tests first: the coordinates command gives the canvas size, the layer's placement and both sets of corners for a layer at scale 100, scaled, turned and moved; a point converted to layer coordinates and painted lands where the canvas point was; the website readout shows the same numbers as the CLI for the same layer and cursor position (decisions 1, 2 and 7).
- [ ] The command, the website readout, `parity.ts`, `schema`, the [CLI reference](../doc/cli.md) and the glossary.

## 2. Shapes

- [ ] Tests first: each shape (decision 4) turns into the points a hand-drawn stroke of the same shape would have, in layer coordinates; `document step paint --shape` and the website shape tool save the same stroke for the same shape; a shape past the canvas edge is cut off as any stroke is (painting to-do decision 3).
- [ ] The stroke builders in the core (decision 3), the `--shape` option, the website shape tools in the `LAYER_TOOLS` registry, `parity.ts`, `schema`, the CLI reference and the glossary.

## 3. Colour sampler

- [ ] Tests first: sampling a point gives the colour shown there (decision 5); a point outside the canvas is refused with a message naming the canvas size; the CLI and the eyedropper give the same colour for the same point.
- [ ] `document sample`, `parity.ts` (the eyedropper as its website control), `schema` and the CLI reference.

## 4. Preview detail

- [ ] Tests first: a cropped and scaled preview matches the same area of the full picture; the grid is drawn only on the preview file, never on the document (decision 6); a crop outside the canvas is refused.
- [ ] The preview options in `scripts/images/preview-flag.ts`, `schema` and the CLI reference. The preview is a CLI output with the canvas as its website equivalent, so the grid gets a `screenOnly`-style reason in `parity.ts`.

## 5. Agent guide

- [ ] The images-cli skill and the CLI reference gain a painting section: the coordinate model, building strokes and shapes, sampling colours and the paint-then-preview loop.
