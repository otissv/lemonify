# Fill layers to-do

A list of what needs doing, in build order, not a plan. A **fill layer** is a layer whose picture is made from its settings rather than from an image or painting, so it stays editable: a gradient layer's colours, angle and type can be changed at any time. It is a new kind of layer beside the pixel, document and workflow layers, placed and blended like them. This comes after the [masks to-do](masks-todo.md), since a fill layer covers the whole canvas and a layer mask limits where it shows. The gradient layer reuses the gradient definition and its renderer built for the gradient tool in section 5 of the [painting to-do](painting-todo.md) (painting decision 34), so a gradient is drawn the same way whether it is a stroke, a mask part or a layer. Every item is built test first, and `tsc`, `biome check .`, Vitest and the Playwright run pass at the end of each section. Every new behaviour gets its website control and its CLI command in the same change, registered in `scripts/images/commands/parity.ts`.

## Decisions

Added and decided on 2026-12-06.

| #   | Decision             | Status             | Rule                                                                                                                                      |
| --- | -------------------- | ------------------ | ----------------------------------------------------------------------------------------------------------------------------------------- |
| 1   | A solid colour layer | Decided 2026-12-06 | Yes, as section 2 after the gradient layer: a colour and an opacity, reusing the fill layer kind; CLI `--colour-layer --settings <json>`. |

## 1. Gradient layer

- [ ] Tests first: a gradient layer draws the gradient its settings give (type, start and end, colour stops) on the canvas, placed and blended like any layer, the same on the server and in both browser engines as the gradient tool's gradient for the same settings; changing its settings is one change that undo takes back; a layer mask limits where it shows.
- [ ] A new layer kind in `src/features/pipeline/layer-kinds`, its sidebar row and its options, added from the Tools panel and the **Edit** menu, in documents and workflows.
- [ ] CLI: `document step add <id> --gradient-layer --settings <json>` and `document step set`, the `DocumentChange` kinds in `parity.ts`, and `schema`.
- [ ] [Layer pipeline](layer-pipeline.md), the glossary, the [CLI reference](../doc/cli.md) and the [document file format](document-file-format.md).

## 2. Solid colour layer

- [ ] Tests first: a solid colour layer covers the canvas with its colour and opacity, placed and blended like any layer, the same on the server and in both browser engines; changing its colour is one change that undo takes back; a layer mask limits where it shows (decision 1).
- [ ] The layer kind in `src/features/pipeline/layer-kinds`, reusing the fill layer's sidebar row, options, Tools panel and **Edit** menu entries, in documents and workflows.
- [ ] CLI: `document step add <id> --colour-layer --settings <json>` and `document step set`, `parity.ts` and `schema`.
- [ ] [Layer pipeline](layer-pipeline.md), the glossary, the [CLI reference](../doc/cli.md) and the [document file format](document-file-format.md).
