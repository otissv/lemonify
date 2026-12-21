# LUT lab to-do

Proposals only, written on 2026-12-20 for review. Nothing here is decided, and the build sections and their checklists are not written yet.

The LUT lab is where users create and edit LUTs. It builds on what the [LUT to-do](lut-todo.md) already built: LUTs in the library (section 1), the LUT step (section 2) and LUT export, which bakes a document's colour steps into a LUT (section 3). A LUT is made in the lab by stacking colour steps on a reference picture and baking them, so the lab adds no new way to describe a colour change, only a place to make one and save it as a LUT. Like every feature, it works the same on the website and the CLI ([CLAUDE.md](../CLAUDE.md)).

## What it does

| Capability             | Proposal                                                                                                                                                           |
| ---------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| Create a LUT           | Start from an identity LUT, stack colour steps with a live preview, and save the result to the library as a LUT.                                                   |
| Edit a LUT             | Open any library LUT, standard or the User's own: it becomes the bottom LUT step, and colour steps added above it change it. Saving bakes the whole stack again.   |
| Reference picture      | The preview shows one of the User's pictures, or a built-in reference: a colour chart, a skin-tone chart or a gradient ramp. The picture is never part of the LUT. |
| Compare                | A before/after split and a toggle between the original LUT and the edited one.                                                                                     |
| See where colours move | A view of the colour cube, or a hue and saturation plot, showing where the LUT moves sampled colours.                                                              |
| Save                   | Grid size (17³, 33³ or 65³) and format (`.cube` or Hald PNG) as in export ([LUT to-do](lut-todo.md), decisions 2 and 3), saved to the library and downloadable.    |

## How it works

| Part               | Proposal                                                                                                                                                                                                                                                                                                                                               |
| ------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| What a lab is      | A lab session is a document of a new kind, **LUT recipe**, whose steps are the LUT's recipe and whose picture is the reference. It reuses the document's step list, undo, live updates and storage, and LUT export bakes it. Steps a LUT cannot hold (blur, masked steps, AI steps) are not offered in the lab.                                        |
| Where it is edited | Its own editor page: the reference picture with the before/after split, the step list limited to colour steps, the cube or plot view, and **Save LUT**. Opening a LUT from the **LUTs** tab on the Library page, or **Edit LUT** on a LUT step, opens the lab on it.                                                                                   |
| Saving             | Saving runs the existing export service on the recipe. **Save as new** adds a new library LUT. **Save** replaces the LUT the lab opened, for the User's own LUTs only; standard LUTs are saved as new.                                                                                                                                                 |
| Recipe kept        | The saved LUT keeps a link to its recipe, so opening it again shows the steps, not only the baked LUT. A LUT imported from a file has no recipe and opens as one LUT step.                                                                                                                                                                             |
| Steps using a LUT  | Replacing a LUT re-renders and live-updates every LUT step that uses it, as editing a shader does for shader steps ([shader lab to-do](shader-lab-todo.md)).                                                                                                                                                                                           |
| Cube view          | Screen only. Draws a sample of grid points as dots moved from their input to their output colour, from the baked LUT.                                                                                                                                                                                                                                  |
| Live updates       | Saving a LUT goes through the LUT service, which publishes the library change through its `ChangePublisher` ([live updates](live-updates.md)).                                                                                                                                                                                                         |
| Parity with CLI    | Creating a recipe (`lut create`), opening a LUT as a recipe (`lut edit <id>`), adding and setting its steps with the existing document step commands, and saving (`lut save`, with `--as-new`, grid size and format) each get a CLI command, registered in `scripts/images/commands/parity.ts`. The page layout, split and cube view are `screenOnly`. |

## Decisions to make

| #   | Decision                                     | Recommendation                                                                                                               |
| --- | -------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------- |
| 1   | How a LUT is made in the lab                 | Colour steps baked by the existing export, not dragging points of the colour cube; point editing can be a colour step later. |
| 2   | What a lab session is stored as              | A document of a new kind, LUT recipe, so step list, undo and live updates are reused.                                        |
| 3   | Whether a saved LUT keeps its recipe         | Yes, linked from the LUT, so it can be edited as steps again.                                                                |
| 4   | Whether **Save** can replace a LUT           | Only the User's own LUTs; standard LUTs are always saved as new.                                                             |
| 5   | Which reference pictures are built in        | A colour chart, a skin-tone chart and a gradient ramp, plus any of the User's pictures.                                      |
| 6   | Whether the cube or plot view is version one | The hue and saturation plot in version one; the 3D cube later.                                                               |

## Known limits

| Limit                        | Detail                                                                                     |
| ---------------------------- | ------------------------------------------------------------------------------------------ |
| Baking loses detail          | Changes sharper than the grid spacing are smoothed by interpolation; 65³ keeps the most.   |
| Imported LUTs have no recipe | A LUT from a file can only be changed by steps above it, never by its original settings.   |
| Masked steps are left out    | A LUT applies to every pixel the same way, so the lab cannot offer masks or local changes. |

## Still open

| Question                                                                     | Recommendation               |
| ---------------------------------------------------------------------------- | ---------------------------- |
| Whether a recipe document shows on the Library page or only via its LUT      | Only via its LUT             |
| Whether the lab opens at `/luts/$id/lab` or as a mode of the document editor | Check routes before deciding |
