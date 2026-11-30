# AI tools to-do

A list of the AI tools Lemonify could add, with what each is for and how much graphics memory (VRAM) it needs, in the order they should be built. It is not a plan: no tool here is designed or agreed yet. Every tool runs a small open model on the person's own machine. None calls an online API.

Upscale is already built (Upscayl's Real-ESRGAN family on ncnn and Vulkan). Some of its models also remove noise, screen patterns from scans and JPEG damage, so those jobs may need no new tool.

## Open models only

Only open-source models are used: the code and the trained weights are free to use, change and sell with, under MIT, Apache 2.0, BSD, CC BY 4.0 or CC0. A model is left out when its licence forbids commercial use (CC BY-NC, "non-commercial research only"), restricts how it may be used (OpenRAIL), or costs money. The licences below are the ones the projects state; each is confirmed from the model's own licence file when the model is chosen, since forks and copies sometimes state another.

## How to read the VRAM figures

The figures are estimates of the peak VRAM for one image, about 1024 px on the long side, in half precision (fp16), from published model sizes and third-party measurements. None has been measured on this machine yet; each tool's VRAM is to be measured before it is built. Larger images need more, unless the tool works in tiles (as Upscale does) or crops to the area it changes. Full precision (fp32) can need about twice as much. Lemonify runs one GPU job at a time (`LEMONIFY_GPU_WORKERS` defaults to 1), so the figure for the largest tool used is what matters, not the sum, but other programs on the machine share the same VRAM.

| Tier   | VRAM       | Runs on                                                  |
| ------ | ---------- | -------------------------------------------------------- |
| Tiny   | under 1 GB | Any GPU with Vulkan, most laptops, often the CPU as well |
| Small  | 1 to 3 GB  | Most GPUs from the last eight years                      |
| Medium | 3 to 6 GB  | Mid-range GPUs (6 GB and up)                             |
| Large  | 6 to 10 GB | 8 to 12 GB GPUs; at the edge of a 10 GB RTX 3080         |
| Huge   | over 10 GB | Not on a 10 GB GPU                                       |

Inpainting does not need much on its own. LaMa, the usual model for removing objects, has 51 million parameters and is a Small tool when it works on a crop around the area to fill, which is how it is normally run. What needs a lot of VRAM is generative fill with a diffusion model, which paints new content from a text prompt. The one open model that fits a 10 GB GPU is Kandinsky 2.2 inpaint (about 2.4 billion parameters, Large). It is not a micro model and is much slower than LaMa, so it comes last, and its VRAM is measured before anything else is built for it. The other diffusion models are left out: Stable Diffusion's OpenRAIL licences restrict use, FLUX.1 Fill [dev] forbids commercial use, and Kandinsky 3 is too large.

## Tools that change the picture

| Tool                        | What it does                                               | What it is for                                                                    | Open models                                           | Licence              | VRAM                                                                                |
| --------------------------- | ---------------------------------------------------------- | --------------------------------------------------------------------------------- | ----------------------------------------------------- | -------------------- | ----------------------------------------------------------------------------------- |
| Upscale (built)             | Enlarges the image 2× to 4× and adds detail                | Small or old images, print                                                        | Real-ESRGAN family                                    | BSD 3; see below     | Small: 0.5 to 2 GB, in tiles                                                        |
| Remove background           | Cuts the subject out and makes the rest transparent        | Product shots, portraits, stickers, a subject on a new background                 | BiRefNet lite, BiRefNet, U²-Net                       | MIT; Apache 2.0      | Small: 1 to 2 GB (lite); Medium: 3 to 4 GB                                          |
| Object removal (inpainting) | Fills a painted area with what was likely behind it        | Removing people, wires, spots, text or your own watermarks                        | LaMa, MI-GAN                                          | Apache 2.0; MIT      | Small: 1 to 3 GB on a crop (MI-GAN: Tiny)                                           |
| Generative fill             | Paints new content into a painted area from a prompt       | Replacing an object or the sky with something described, such as "a wooden bench" | Kandinsky 2.2 inpaint                                 | Apache 2.0           | Large: about 6 to 8 GB; about 4 GB with the prior moved off the GPU when it is done |
| Denoise                     | Removes sensor noise and keeps detail                      | Low-light and high-ISO photos                                                     | SCUNet, NAFNet                                        | Apache 2.0; MIT      | Small: 1 to 3 GB, in tiles                                                          |
| Deblur                      | Sharpens motion and focus blur                             | Shaky or slightly missed shots                                                    | NAFNet                                                | MIT                  | Small: 1 to 3 GB, in tiles                                                          |
| Colourise                   | Adds plausible colour to black-and-white photos            | Old family photos, archive scans                                                  | DDColor (tiny, large)                                 | Apache 2.0           | Small: 1 to 3 GB                                                                    |
| Face restoration            | Rebuilds the detail of small or damaged faces              | Old photos, group shots, heavily compressed images                                | RestoreFormer++, PMRF                                 | Apache 2.0; MIT      | Small: 1 to 3 GB (faces are worked at 512 px)                                       |
| Low-light enhance           | Brightens dark photos without blowing out the bright parts | Night and indoor shots                                                            | Retinexformer, HVI-CIDNet, MIRNet (low-light weights) | MIT; MIT; Apache 2.0 | Tiny; MIRNet Small: 1 to 2 GB                                                       |

## Tools that make a selection (a mask) for later steps

A mask is a black-and-white picture of what is selected. These tools need a design first for how a mask feeds a later step, which the [editor pipeline plan](editor-pipeline-plan.md) leaves to the first such tool.

| Tool                      | What it does                            | What it is for                                                    | Open models                                             | Licence         | VRAM                                 |
| ------------------------- | --------------------------------------- | ----------------------------------------------------------------- | ------------------------------------------------------- | --------------- | ------------------------------------ |
| Click to select           | Selects an object from a click or a box | Applying any step to one object only                              | MobileSAM, EfficientSAM, SAM 2 tiny                     | Apache 2.0      | Tiny to Small: under 2 GB            |
| Person or portrait select | Selects the people, hair included       | Portrait edits, background blur                                   | BiRefNet portrait, MODNet                               | MIT; Apache 2.0 | Tiny (MODNet) to Small: 1 to 2 GB    |
| Depth map                 | Estimates how far away each pixel is    | Portrait focus (a fake shallow depth of field), fog, near and far | Depth Anything V2 Small (Small only)                    | Apache 2.0      | Small: about 1 GB                    |
| Face detection            | Finds the faces                         | Privacy blur, cropping to faces                                   | YuNet                                                   | MIT             | Tiny (the CPU is enough)             |
| Saliency (smart crop)     | Finds what draws the eye                | Cropping to many sizes without cutting off the subject            | U²-Net saliency                                         | Apache 2.0      | Tiny                                 |
| Sky selection             | Selects the sky                         | Replacing the sky, or grading the sky apart from the land         | Sky-Segmentation (xiongzhu666, a small U²-Net), CLIPSeg | MIT; Apache 2.0 | Tiny: under 1 GB; CLIPSeg about 1 GB |

## Tools for the library

These work on the library, not the picture, so they are a separate feature from the pipeline.

| Tool                  | What it does                                       | What it is for                                          | Open models         | Licence         | VRAM               |
| --------------------- | -------------------------------------------------- | ------------------------------------------------------- | ------------------- | --------------- | ------------------ |
| Search by meaning     | Turns each image into numbers that can be compared | Searching for "beach at sunset", finding similar images | CLIP, SigLIP (base) | MIT; Apache 2.0 | Small: about 1 GB  |
| Captions and alt text | Writes a one-line description of an image          | Alt text on exports, library search                     | Florence-2 base     | MIT             | Small: 1.5 to 3 GB |
| Text reading (OCR)    | Reads the text in an image                         | Searching screenshots and scans                         | PaddleOCR           | Apache 2.0      | Tiny               |

## Left out

| Model                            | Was for           | Why it is left out                                                                                                                                                                                                                                                                                                                                           |
| -------------------------------- | ----------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| CodeFormer                       | Face restoration  | S-Lab licence: non-commercial only.                                                                                                                                                                                                                                                                                                                          |
| GFPGAN                           | Face restoration  | Its code is Apache 2.0, but its licence file also bundles NVIDIA's StyleGAN2 licence (research or evaluation only) and code from DFDNet (CC BY-NC-SA 4.0) without saying which files they cover, and the trained weights have no stated licence. Weights with no licence are not open source. It comes back if its authors give the weights an open licence. |
| Zero-DCE                         | Low-light enhance | The authors' release is CC BY-NC 4.0, non-commercial. MIT copies exist but are other people's retrainings, not checked.                                                                                                                                                                                                                                      |
| GPEN                             | Face restoration  | "For academic and non-commercial use only" (Alibaba).                                                                                                                                                                                                                                                                                                        |
| SCRFD (InsightFace)              | Face detection    | InsightFace's trained models are for non-commercial research only.                                                                                                                                                                                                                                                                                           |
| Mask2Former (ADE20K)             | Sky selection     | Its code is MIT, but its trained weights are CC BY-NC 4.0 (its MODEL_ZOO.md), so commercial use is forbidden.                                                                                                                                                                                                                                                |
| SkyAR                            | Sky selection     | CC BY-NC-SA 4.0, non-commercial.                                                                                                                                                                                                                                                                                                                             |
| skywater_seg                     | Sky selection     | Tagged MIT, but built on SegFormer, whose NVIDIA licence is non-commercial.                                                                                                                                                                                                                                                                                  |
| Depth Anything V2 Base and Large | Depth map         | CC BY-NC 4.0. Only the Small model is Apache 2.0.                                                                                                                                                                                                                                                                                                            |
| RMBG (BRIA)                      | Remove background | Non-commercial; commercial use needs a paid licence.                                                                                                                                                                                                                                                                                                         |
| Stable Diffusion 1.5, SDXL       | Generative fill   | OpenRAIL licences restrict use, so they are not open source, and they are not micro models.                                                                                                                                                                                                                                                                  |
| FLUX.1 Fill [dev]                | Generative fill   | Non-commercial licence, and over 10 GB.                                                                                                                                                                                                                                                                                                                      |
| Kandinsky 3 and 3.1 inpaint      | Generative fill   | Apache 2.0, but about 12 billion parameters: over 10 GB.                                                                                                                                                                                                                                                                                                     |

## Build order

Ordered by how useful a tool is, keeping to what runs on a 10 GB RTX 3080. All of these are Small or Tiny except generative fill, which is Large and comes last.

1. Remove background.
2. Click to select, which brings the mask design every selection tool needs.
3. Object removal (LaMa on a crop around the painted area).
4. Depth map, then portrait focus built on it.
5. Sky selection (Sky-Segmentation; CLIPSeg selects by words instead, such as "sky").
6. Denoise.
7. Face restoration.
8. Person or portrait selection.
9. Face detection, with privacy blur.
10. Saliency, with smart crop.
11. Colourise.
12. Deblur.
13. Low-light enhance.
14. The library tools: search by meaning, then captions, then text reading.
15. Generative fill (Kandinsky 2.2 inpaint), once its VRAM is measured on this machine.

## Before the first tool

- **Upscale's models.** The Upscale catalogue (`src/lib/images/upscale-models.json`) does not record each model's licence. Many of Upscayl's models are CC BY 4.0, which is open but requires credit (`4xLSDIRCompactC3` is one), but each is to be checked, and any that is not open removed.
- **Masks.** Built first, the traditional way, in the [masks to-do](masks-todo.md). A selection tool then makes the content of a mask.
- **Engine.** Upscale runs on ncnn and Vulkan. Most models here are published for ONNX Runtime, so a second model engine is likely needed, chosen with the first tool.
