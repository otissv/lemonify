# AI tools to-do

A list of the AI tools Lemonify could add, with what each is for and how much graphics memory (VRAM) it needs, in the order they should be built. It is not a plan: only the decisions below are agreed. Every tool runs a small open model on the person's own machine. None calls an online API.

Upscale is already built (Upscayl's Real-ESRGAN family on ncnn and Vulkan). Some of its models also remove noise, screen patterns from scans and JPEG damage, so those jobs may need no new tool.

## Decisions

Decisions 1 to 8 agreed on 2026-12-07, 9 to 11 on 2026-12-08 and 12 to 30 on 2026-12-11, for the first tool and the engine the later tools share.

| #   | Decision                                 | Status  | Rule                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                          |
| --- | ---------------------------------------- | ------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 1   | First tool                               | Decided | Remove background, with BiRefNet lite (MIT, 1 to 2 GB VRAM), first in the build order.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                        |
| 2   | Engine for the new tools                 | Decided | ONNX Runtime (`onnxruntime-node`, MIT) on its WebGPU backend, inside the existing GPU worker, as a new `OnnxEngine` behind `AiEngine`. Its Linux build carries Dawn over Vulkan, so one code path runs on AMD, Intel and NVIDIA GPUs; AMD is covered by testing on NVIDIA and on lavapipe (software Vulkan), with no AMD machine. Not yet run on this machine: the first task loads BiRefNet lite with it.                                                                                                                                                                                                                                    |
| 3   | Upscale's engine                         | Decided | Upscale keeps the Upscayl ncnn CLI. Each tool names one engine in its registry entry, and the two engines live side by side.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                  |
| 4   | AI steps in the browser                  | Decided | Built with Remove background: `onnxruntime-web` on WebGPU runs the same model files in the browser. Exports, workflows and the CLI always run on the server.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                  |
| 5   | What Remove background outputs           | Decided | A mask on the layer, which the existing mask tools can correct. The original pixels stay.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                     |
| 6   | How the server gets model files          | Decided | Downloaded the first time a tool is used, from a fixed address, checked against its SHA-256 fingerprint, and kept on disk with its licence file. Each model's licence and any required credit are recorded in the model catalogue (a JSON file like `upscale-models.json`), which the Credits page is built from.                                                                                                                                                                                                                                                                                                                             |
| 7   | Browser or server                        | Decided | A global switch (Server or Browser) and a per-tool switch that overrides it (Use global, Server, Browser), kept in this browser, with no CLI command (screen-only in `parity.ts`). The default is Server, so no model downloads until Browser is chosen. Browser is greyed out, with the reason, where WebGPU is missing. A browser downloads a model the first time its tool runs there, then keeps it.                                                                                                                                                                                                                                      |
| 8   | Licences and credits                     | Decided | A Credits page lists only the models whose licence requires credit (CC BY 4.0), each with its authors, a link and the licence named. No other model is listed, and licences are not shown anywhere else in the UI. The other models' licence files ship next to their weights.                                                                                                                                                                                                                                                                                                                                                                |
| 9   | Credits as built                         | Decided | Agreed 2026-12-08: rework commit `cebbe68` to match decision 8. Remove the credit line under the model picker and the licence columns from `pnpm images models`; add the Credits page with only the CC BY 4.0 models, and a CLI `credits` command for parity. Licence data stays in the catalogue.                                                                                                                                                                                                                                                                                                                                            |
| 10  | How Remove background is built           | Decided | Agreed 2026-12-08: in one change, server and browser together (decisions 1 to 7), not in two parts.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                           |
| 11  | Remove background in the browser         | Decided | Agreed 2026-12-08: the browser runs ISNet general-use (Apache-2.0, 179 MB), which runs fully on WebGPU; the server keeps BiRefNet lite. For Remove background this replaces decision 4's same model in the browser, so browser and server mattes differ.                                                                                                                                                                                                                                                                                                                                                                                      |
| 12  | Click to select model                    | Decided | Agreed 2026-12-11: SAM 2.1 tiny (Apache-2.0), `onnx-community/sam2.1-hiera-tiny-ONNX` at commit `814a066`, fp16 vision encoder and prompt encoder with mask decoder (78 MB), in both the server and the browser. Measured 2026-12-11: about 1.1 GB VRAM on the RTX 3080, 70 ms to encode and 20 ms per click there; 0.65 to 1 s to encode and 260 to 340 ms per click in the browser on the Intel iGPU. Chosen over SlimSAM-77, which used about 3.3 GB VRAM, ignored remove points and has no box input.                                                                                                                                     |
| 13  | How clicks run                           | Decided | Agreed 2026-12-11: the picture is encoded once and each click is decoded on its own, on the server or in the browser as decision 7's switch says. The server keeps the encoded picture for the open layer and drops it when the layer changes; the browser keeps it in the tab.                                                                                                                                                                                                                                                                                                                                                               |
| 14  | What Click to select keeps               | Decided | Agreed 2026-12-11: the result is an image part in the layer's mask, saved to the library once, as for Remove background (decision 5). The clicks are not kept, and exports never run the model again.                                                                                                                                                                                                                                                                                                                                                                                                                                         |
| 15  | Click to select inputs                   | Decided | Agreed 2026-12-11: add points, remove points (Alt-click) and a dragged box, which can be combined, with Apply and Cancel.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                     |
| 16  | Object removal model                     | Decided | Agreed 2026-12-11: LaMa, `Carve/LaMa-ONNX` `lama_fp32.onnx` at commit `c3c0c9e` (Apache-2.0, 208 MB, SHA-256 `1faef530…`), fixed 512 × 512 input. Measured 2026-12-11: 862 MB VRAM and 212 ms on the RTX 3080, 1.7 s on the CPU, 205 ms in the browser on the Intel iGPU with output identical to the CPU's. Chosen over OpenCV's LaMa (wrong output on WebGPU) and MI-GAN (left a smear on the tiger test).                                                                                                                                                                                                                                  |
| 17  | Object removal in the browser            | Decided | Agreed 2026-12-11: yes, the same LaMa file on WebGPU, under decision 7's switch.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                              |
| 18  | How the area is marked                   | Decided | Agreed 2026-12-11: painted over with a brush, with its own size, Undo and Clear, then Apply. The CLI takes the area as a mask image or rectangles.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                            |
| 19  | What Object removal changes              | Decided | Agreed 2026-12-11: a new pixel layer above, holding only the filled area, saved to the library once; exports never run the model again.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                       |
| 20  | Large areas                              | Decided | Agreed 2026-12-11: one crop around the area, with a margin, scaled to 512 and back.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                           |
| 21  | Depth map model                          | Decided | Agreed 2026-12-11: Depth Anything V2 Small (Apache-2.0), `onnx-community/depth-anything-v2-small` `onnx/model_fp16.onnx` at commit `4472b73` (50 MB, SHA-256 `2df6223f…`). Measured 2026-12-11 on the 330 × 220 tiger: 19 ms and 263 MB VRAM on the RTX 3080, 262 ms on the CPU, 21 ms in the browser on the Intel iGPU (0.75 s to load); mean difference from fp32 1.1 grey levels of 255. Chosen over fp32 (99 MB, 382 MB VRAM, 2.3 s to load in the browser) and q4f16 (depth off by about 19 grey levels on average).                                                                                                                     |
| 22  | Depth map in the browser                 | Decided | Agreed 2026-12-11: yes, the same file on WebGPU, under decision 7's switch.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                   |
| 23  | What Depth map produces                  | Decided | Agreed 2026-12-11: an image part in the layer's mask, near white and far black, saved to the library once, as for Remove background (decision 5).                                                                                                                                                                                                                                                                                                                                                                                                                                                                                             |
| 24  | Depth map input size                     | Decided | Agreed 2026-12-11: the long side scaled to 518 and both sides to a multiple of 14, keeping the picture's proportions; the depth is scaled back to the layer's size. For pictures larger than 518 the model's own preprocessor scales the short side to 518 instead; agreed 2026-12-11 to keep the long side at 518.                                                                                                                                                                                                                                                                                                                           |
| 25  | What portrait focus adds                 | Decided | Agreed 2026-12-11; changed 2026-12-12: a new AI step, Portrait focus, in the Tools panel's AI menu beside Upscale. It blurs the picture before it more the farther each pixel is from the focus. Its depth is worked out once when the step is added, with the Depth map model (decision 21), and kept with the step, not in the library (library page decision 13); exports read the saved depth and never run the model again.                                                                                                                                                                                                              |
| 26  | How the blur follows depth               | Decided | Agreed 2026-12-11: graded: the picture is blurred at several strengths and each pixel takes the one its distance from the focus calls for, in the core renderer shared by the server and exports.                                                                                                                                                                                                                                                                                                                                                                                                                                             |
| 27  | Portrait focus settings                  | Decided | Agreed 2026-12-11: a focus point, picked by clicking the canvas or typing a depth, Blur strength, and Depth of field (the width of the sharp band). The CLI takes the same values as flags.                                                                                                                                                                                                                                                                                                                                                                                                                                                   |
| 28  | Portrait focus in the browser            | Decided | Agreed 2026-12-11: yes, the depth is worked out in the browser under decision 7's switch when the step is added, with the same Depth map file; the blur renders like other steps.                                                                                                                                                                                                                                                                                                                                                                                                                                                             |
| 29  | Portrait focus in workflows              | Decided | Agreed 2026-12-11: not offered in workflows; one saved depth fits only the picture it was worked out from.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                    |
| 30  | Portrait focus depth out of date         | Decided | Agreed 2026-12-11: when the picture before the step changes after its depth was saved, the step shows "The depth is out of date" with a Work out again button, and keeps blurring with the old depth stretched to fit until then. The model runs only when the person asks; the CLI has the same command.                                                                                                                                                                                                                                                                                                                                     |
| 31  | Sky selection model                      | Decided | Agreed 2026-12-12: Sky-Segmentation (U²-Net, MIT, xiongzhu666/Sky-Segmentation-and-Post-processing), `JianyuanWang/skyseg` `skyseg.onnx` at commit `3ba8c6d` (168 MB, SHA-256 `ab9c34c6…`). Measured 2026-12-12 on two 1024 px photos: 0.58 s to load and about 40 ms a run on the RTX 3080, 0.31 s and 170 to 230 ms on the CPU; clean edges round bridge cables and castle spires. Chosen over CLIPSeg rd64 refined (fp16 and q4f16), whose 352 × 352 masks lost thin and pointed shapes.                                                                                                                                                   |
| 32  | Sky selection in the browser             | Decided | Agreed 2026-12-12: yes, the same file on WebGPU, under decision 7's switch.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                   |
| 33  | What sky selection produces              | Decided | Agreed 2026-12-12: an image part in the layer's mask, sky white and the rest black, saved to the library once, as for Remove background and Depth map (decisions 5 and 23).                                                                                                                                                                                                                                                                                                                                                                                                                                                                   |
| 34  | Sky selection input size                 | Decided | Agreed 2026-12-12: 320 × 320, stretched, as the original project runs it; the mask is scaled back to the layer's size.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                        |
| 35  | Denoise model                            | Decided | Agreed 2026-12-12: SCUNet real PSNR (Apache-2.0, `cszn/SCUNet`), `artiva-ai/modelos` `scunet_color_real_psnr_512.onnx` at commit `2f55285` (74 MB, SHA-256 `2ead3aa0…`), fixed 512 × 512 input. Measured 2026-12-12 on a 1280 × 957 photo with sensor-like noise added (22.70 dB): 28.33 dB; 6.7 s to load and 3.4 s for 9 tiles on the RTX 3080, 5.5 min on the CPU. Chosen over Heliosoph's any-size copy of the same weights (the same result, 15.5 s on the GPU, two files) and NAFNet-SIDD (468 MB, input format not stated; 11.12 dB as run).                                                                                           |
| 36  | How Denoise changes the picture          | Decided | Agreed 2026-12-12: an AI step that gives the denoised picture, as Upscale does; a step mask limits it to part of the picture.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                 |
| 37  | Denoise on large pictures                | Decided | Agreed 2026-12-12: 512 × 512 tiles with a 32 px overlap, blended where they overlap.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                          |
| 38  | Denoise in the browser                   | Decided | Agreed 2026-12-12: yes, the same file on WebGPU under decision 7's switch, Server by default.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                 |
| 39  | Denoise settings                         | Decided | Agreed 2026-12-12: none beyond the model; the step's mask and density soften it.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                              |
| 40  | Where a Portrait focus depth is stored   | Decided | Agreed 2026-12-12: in a store of its own, like painted strokes: saved with the change that sets it, and dropped once neither the pipeline nor its undo history reaches it. Depths already saved to the library are not carried over.                                                                                                                                                                                                                                                                                                                                                                                                          |
| 41  | Face restoration model                   | Decided | Agreed 2026-12-12: RestoreFormer++ (Apache-2.0, `wzhouxiff/RestoreFormerPlusPlus`), `MiCkSoftware/image_postprocess` `RestoreFormer_PP.onnx` (294 MB, SHA-256 `f4db5a89…`), with YuNet 2023mar (MIT, `opencv/face_detection_yunet`, 233 KB) to find the faces. Measured 2026-12-12 on six photos with 15 faces on the RTX 3080: on the server 3.3 s to load and about 0.21 s a face; in the browser 8.1 s to load and 0.22 to 0.30 s a face; both match the CPU (largest difference 0.07 of 255); about 2 GB of VRAM. Chosen over dnnagy's conversion of the same model (its output does not depend on its input) and PMRF (no ONNX version). |
| 42  | How Face restoration changes the picture | Decided | Agreed 2026-12-12: an AI step, as Denoise is: it finds every face, restores each at 512 px and blends it back with a 40 px soft edge; a step mask limits it to part of the picture.                                                                                                                                                                                                                                                                                                                                                                                                                                                           |
| 43  | Which faces Face restoration restores    | Decided | Agreed 2026-12-12: faces with a detection score of 0.5 or more.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                               |
| 44  | Face restoration in the browser          | Decided | Agreed 2026-12-12: yes, the same files on WebGPU under decision 7's switch, Server by default, as Denoise.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                    |
| 45  | Face restoration settings                | Decided | Agreed 2026-12-12: Strength, 0 to 100%, 100% by default, mixing the restored face with the original.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                          |
| 46  | Person selection model | Decided | Agreed 2026-12-13: BiRefNet portrait (MIT, `ZhengPeng7/BiRefNet`), `onnx-community/BiRefNet-portrait-ONNX` `model_fp16.onnx` at commit `dd7167f6` (490 MB, SHA-256 `4c05930c…`). Measured 2026-12-13 on six photos: on the RTX 3080 37 s to load and 10 to 20 s a picture; it needs between 6.8 and 8.5 GB of VRAM (measured again 2026-12-13: it ran out of graphics memory with 7.4 GB free); 30 to 75 s a picture on the CPU in the trial, and about 20 s a picture through `OnnxEngine` on the CPU. Agreed again 2026-12-13 with decision 49. It selected everyone in a group selfie but missed the back row of an old family photo. Chosen over BiRefNet lite (selects any object that stands out) and MODNet (missed people in 3 of 6 photos). |
| 47  | What person selection produces | Decided | Agreed 2026-12-13: an image part in the layer's mask, people white and the rest black, saved to the library once, as for Sky selection (decision 33). |
| 48  | Person selection in the browser | Decided | Agreed 2026-12-13: server only, as Upscale; BiRefNet portrait runs out of WebAssembly memory in the browser (`std::bad_alloc`), as BiRefNet lite does (decision 11). Decision 7's switch does not offer Browser for it. |
| 49  | When the GPU cannot hold a model | Decided | Agreed 2026-12-13: before loading a model on WebGPU, read the Vulkan memory budget with `vulkaninfo` and run on the CPU when the model's need does not fit; also catch the out-of-memory error and run that picture again on the CPU. It says when it ran on the CPU. Applies to every ONNX tool. Needs `vulkan-tools` installed. |
| 50  | Face detection model | Decided | Agreed 2026-12-13: YuNet (MIT, 233 KB), the file already pinned for Face restoration (`face_detection_yunet_2023mar.onnx` at commit `3cc26e7`), on the server and in the browser. Its input is fixed at 640 × 640. Chosen over UltraFace (MIT, finds fewer faces). |
| 51  | How small faces are found | Decided | Agreed 2026-12-13: the whole picture, plus overlapping 640 px and 320 px tiles of it at full size, joined into one box per face. Measured 2026-12-13 on the CPU, 2048 × 1150 crowd photo: whole picture only 64 faces, with 640 px tiles 220 (0.45 s), with 640 and 320 px tiles 458 (1.4 s) with a few false boxes, such as one on a jacket. |
| 52  | What Face detection produces | Decided | Agreed 2026-12-13: a Face selection mask part, faces white and the rest black, saved to the library once, as Person selection (decision 47). Privacy blur is the existing Blur step with this mask. |
| 53  | Shape over each face | Decided | Agreed 2026-12-13: an ellipse 25% larger than the detected box, with a soft edge. |
| 54  | Face selection in the browser | Decided | Agreed 2026-12-13: yes, the same YuNet file on WebGPU, under decision 7's switch. |
| 55  | Saliency model | Decided | Agreed 2026-12-13: U²-Net (Apache 2.0, `xuebinqin/U-2-Net`), `u2net.onnx` from rembg's release v0.0.0 (176 MB, SHA-256 `8d10d2f3…`), licence file the same as ISNet's (SHA-256 `c71d239d…`). Measured 2026-12-13 on the CPU, four photos at 320 × 320: 0.25 to 0.64 s a picture, mattes close to ISNet's. Chosen over U²-Netp (4.4 MB, patchier mattes), ISNet (0.79 to 1.26 s) and BiRefNet lite (8.9 to 10.9 s). Not used for Remove background: it fades dark clothing and people behind the front. |
| 56  | Where smart crop is offered | Decided | Agreed 2026-12-13: a fourth choice, "Subject (AI)", beside Off, Entropy and Attention in the Position control of Sharp's resize and crop, so workflows, documents and the CLI's `position` option all reach it. The step then needs U²-Net's result, as an AI step does. |
| 57  | Where the crop is placed | Decided | Agreed 2026-12-13: Sharp's Attention chooses inside the subject's box (the box U²-Net's matte gives, widened to the crop's size on the side the subject fits). Measured 2026-12-13 on four photos at 9:16, 1:1 and 16:9: it kept the face in every portrait crop and the tiger's head at 1:1 and 16:9; at 9:16 the tiger's head was cut by every placement tried. Chosen over centring on the subject's box nudged up, keeping the most subject, and centring on the subject's centre of mass, which each cut heads or faces in more crops. |
| 58  | Smart crop in the browser | Decided | Agreed 2026-12-13: yes, the same U²-Net file, under decision 7's switch. |
| 59  | What the Subject (AI) resize keeps | Decided | Agreed 2026-12-13: U²-Net's matte (a small grey picture) of the picture before the step, kept as AI step results are; the resize stays an ordinary Sharp step that reads it when it draws, so changing its width, height or fit needs no new run. In a workflow each input picture gets its own run. The browser's renderer shows the server's picture for the step, as it does for Attention. Chosen over keeping the finished cropped picture as the step's result. |
| 60  | Colourise model | Decided | Agreed 2026-12-13: DDColor large (Apache-2.0, `piddnad/DDColor`), the authors' default checkpoint `ddcolor_modelscope.pth` (`piddnad/DDColor-models` at commit `e9e7b527`, SHA-256 `17c460d7…`), exported by us to ONNX fp32 with the source at commit `2adb63f`, opset 17, input fixed at 512 × 512 (980 MB). Measured 2026-12-13 on seven photos: on the RTX 3080 2378 MiB VRAM, 6.1 s to load and 180 to 195 ms a picture; 2.3 s a picture on the CPU; in the browser on the Intel iGPU 8 s to load and about 230 ms a picture; GPU and browser match the CPU. fp16 copies give wrong colours on WebGPU (mean a/b difference 12 to 19, also with sensitive ops kept in fp32), so only fp32 is used. Chosen over DDColor tiny (orange cast on an old portrait, weaker on an old family photo) and edgetools' tiny fp16 copy (wrong on WebGPU). |
| 61  | Where the Colourise model is downloaded from | Decided | Agreed 2026-12-13, changed the same day: our ONNX export, with DDColor's Apache-2.0 licence file and a note on how it was made, is a release asset on the public `otissv/lemonify` GitHub repo (release `models-ddcolor-1`), pinned by URL and SHA-256 in the catalogue (decision 6); the user publishes it. Chosen over a Hugging Face repo (not wanted), placing the file on each server by hand and the server exporting it itself with PyTorch. |
| 62  | How Colourise changes the picture | Decided | Agreed 2026-12-13: an AI step that keeps the picture's own lightness (L) at full size and takes the colour (a/b) from the model's 512 × 512 result, scaled to the picture's size; a step mask limits it to part of the picture, as Denoise (decision 36). Chosen over the model's 512 × 512 picture scaled back up. |
| 63  | Colourise in the browser | Decided | Agreed 2026-12-13: yes, the same fp32 file on WebGPU under decision 7's switch, Server by default; the browser downloads 980 MB once and keeps it in 64 MB parts. |
| 64  | Colourise settings | Decided | Agreed 2026-12-13: Strength, 0 to 100%, 100% by default, mixing the model's colour with grey, as Face restoration's (decision 45); changing it needs no new run. Chosen over no settings. |
| 65  | Deblur model | Decided | Agreed 2026-12-13: Restormer (MIT, `swz30/Restormer`), the authors' motion deblurring checkpoint (`motion_deblurring.pt` from the `swzamir/Restormer` Space, SHA-256 `e17e1875…`) and single-image defocus checkpoint (`single_image_defocus_deblurring.pth` from `deepinv/Restormer`, SHA-256 `7dce451f…`), exported by us to ONNX fp32 with the source at commit `68dc6ac`, opset 17, input fixed at 512 × 512 (about 106 MB each). Measured 2026-12-13 on three photos with motion, shake and defocus blur added: Restormer motion best on motion blur, Restormer defocus best on focus blur, neither helps the other kind, and no model fixed a strong random shake; on the RTX 3080 0.72 s a tile and 5.7 GB VRAM; in the browser 0.77 s a tile; about 15 s a tile on the CPU; GPU and browser match the CPU (largest difference 0.0003). Chosen over NAFNet GoPro width64 (MIT, 272 MB, 0.11 s a tile and 1.3 GB, but blue and yellow blotches on strong blur and no focus model) and Restormer motion only. |
| 66  | How the blur type is chosen | Decided | Agreed 2026-12-13: one Deblur tool with a Blur setting, Motion or Focus, Motion by default; changing it runs the step again. Chosen over two tools. |
| 67  | Where the Deblur models are downloaded from | Decided | Agreed 2026-12-13: our ONNX exports, with Restormer's MIT licence file and a note on how they were made, are release assets on the public `otissv/lemonify` GitHub repo (release `models-restormer-1`), pinned by URL and SHA-256 in the catalogue (decision 6), as Colourise (decision 61); the user publishes it. |
| 68  | How Deblur changes the picture | Decided | Agreed 2026-12-13: an AI step that gives the sharpened picture, in 512 × 512 tiles with a 32 px overlap blended where they overlap; a step mask limits it to part of the picture, as Denoise (decisions 36 and 37). |
| 69  | Deblur in the browser | Decided | Agreed 2026-12-13: yes, the same files on WebGPU under decision 7's switch, Server by default. |
| 70  | Deblur settings | Decided | Agreed 2026-12-13: Strength, 0 to 100%, 100% by default, mixing the sharpened picture with the original, as Face restoration's (decision 45); changing it needs no new run. Chosen over no settings beyond the blur type. |
| 71  | Low-light model | Decided | Agreed 2026-12-14: HVI-CIDNet Generalization (MIT, `Fediory/HVI-CIDNet`), `Fediory/HVI-CIDNet-Generalization` `model.safetensors` at commit `51481ef` (SHA-256 `22914071…`), exported by us to ONNX fp32 with the source at commit `1a695d6`, opset 17, any picture size (8 MB); its HVI colour conversion rewritten with `torch.where` for the export, giving the same output. Measured 2026-12-13 on three photos darkened to two levels: the best on average, natural and low in noise; a 512 × 512 tile takes 108 ms and 1330 MiB VRAM on the RTX 3080 (0.7 s to load), 112 ms in the browser (2 s to load), 0.9 s on the CPU; GPU and browser match the CPU; a whole 1920 × 1080 picture runs out of memory on both. Chosen over Retinexformer LOL v2 real (grain, a green cast on one photo) and CIDNet's LOLv1 and SICE weights (grain; too dim). MIRNet is left out: Academic Public License, non-commercial. |
| 72  | Where the Low-light model is downloaded from | Decided | Agreed 2026-12-14: our ONNX export, with CIDNet's MIT licence file and a note on how it was made, is a release asset on the public `otissv/lemonify` GitHub repo (release `models-cidnet-1`), pinned by URL and SHA-256 in the catalogue (decision 6), as decisions 61 and 67; the user publishes it. |
| 73  | How Low-light enhance changes the picture | Decided | Agreed 2026-12-14: an AI step that gives the brightened picture, in 512 × 512 tiles with a 32 px overlap blended where they overlap, as Denoise and Deblur (decision 68); a step mask limits it. Measured: tiles came within 26 to 31 dB of a whole-picture run with no seams. Chosen over a small run carried to full size as a gain, which brought the noise back. |
| 74  | Low-light enhance in the browser | Decided | Agreed 2026-12-14: yes, the same file on WebGPU under decision 7's switch, Server by default. |
| 75  | Low-light enhance Strength | Decided | Agreed 2026-12-14: Strength, 0 to 100%, 100% by default, mixing the result with the picture before the step, as Deblur (decision 70); changing it needs no new run. |
| 76  | Low-light Brightness setting | Decided | Agreed 2026-12-14: none; the model chooses the level and Strength tones it down. Chosen over a gamma curve before the model, which would run it again on each change. |
| 77  | Search model | Decided | Agreed 2026-12-14: SigLIP 2 base (Apache-2.0), `onnx-community/siglip2-base-patch16-224-ONNX` at commit `dedd1e3`: `vision_model.onnx` (371807752 bytes, SHA-256 `c0573e3f…`) and `text_model.onnx` (1129469657 bytes, SHA-256 `baf12d94…`), 768 numbers a picture, text lowercased and padded to 64 tokens, understands other languages. Measured 2026-12-14 on 44 pictures and 20 searches: the right picture first in 11 of 11, with the clearest gap (0.12 to 0.18 against 0.07); 116 ms a picture on the CPU; 247 to 312 ms on WebGPU, 1187 MiB VRAM; GPU matches the CPU. No model gave sensible results for searches with no match. Chosen over SigLIP base (11 of 11, smaller gap, no licence on the ONNX copy, English only) and CLIP B/32 (8 of 11). |
| 78  | Where the search model runs | Decided | Agreed 2026-12-14: the CPU worker pool, faster than WebGPU for this model and using no VRAM. Chosen over the GPU pool with a CPU fallback. |
| 79  | Where the picture numbers are kept | Decided | Agreed 2026-12-14: pgvector, a `vector(768)` column, one row per picture and model (3 KB), deleted with the picture; a search is one SQL query (`<=>`) returning only the top matches, with owner, name matches and "More like this" in the same query; an HNSW index if the library grows past tens of thousands of pictures. Every Postgres server, test database and CI image needs the extension (`CREATE EXTENSION vector` in the migration); queries use `knex.raw`. Chosen over a Postgres table compared in Node (every search fetches every picture's numbers, or needs a cache in each process) and files in `.data`. |
| 80  | When pictures are worked out | Decided | Agreed 2026-12-14: a background job when a picture is added, plus one job for the existing library; the library page shows how many pictures are waiting. Chosen over on the first search and a button. |
| 81  | How search is offered | Decided | Agreed 2026-12-14: the existing library search box finds by file name and by meaning, name matches first; search moves from screen-only to the server (changes library-page-todo decision 7, search and sort); the CLI gets `source search <text>`. Chosen over a separate "By meaning" switch. |
| 82  | Which search results are shown | Decided | Agreed 2026-12-14: pictures scoring within 0.03 of the best match, at most 50, the margin tuned on the library during the build; a search with no real match still shows its closest few. Chosen over a fixed top 20 and an absolute score threshold. |
| 83  | "More like this" | Decided | Agreed 2026-12-14: yes, in a picture's actions in the library, ranking by the numbers already kept with no model run; the CLI gets `source similar <id>`. |
| 84  | Search by meaning in the browser | Decided | Agreed 2026-12-14: no, server only; running the text model in the browser would save about 0.2 s for a 1.1 GB download. |
| 85  | Captions model | Decided | Agreed 2026-12-14: Florence-2 base, `onnx-community/Florence-2-base-ft` at commit `e88a44e`, MIT: best captions in the 44-picture trial, 1.1 GB, about 3.0 s per picture on the CPU; large was no better, 3× slower and wrote nonsense on WebGPU. |
| 86  | Where captions run | Decided | Agreed 2026-12-14: the CPU worker pool, as search by meaning; WebGPU was slower (5.3 to 6.1 s per picture) and took 2554 MiB of graphics memory; not in the browser. |
| 87  | Caption length | Decided | Agreed 2026-12-14: one sentence, from the short-caption prompt. |
| 88  | When captions are written | Decided | Agreed 2026-12-14: in the background: on upload, and a low-priority job for the existing library, as `search-pictures`. |
| 89  | Editing captions | Decided | Agreed 2026-12-14: yes; an edited caption is kept and never overwritten by the model; the website gets an editable field, the CLI `source caption <id> [text]`. |
| 90  | How captions are used | Decided | Agreed 2026-12-14: shown and edited on the picture, alt text on exports, and matched by library search after names and before meaning. |
| 91  | Where the captions model comes from | Decided | Agreed 2026-12-14: the four fp32 ONNX files from `onnx-community/Florence-2-base-ft` at `e88a44e`, SHA-256 pinned, with the MIT `LICENSE` from `microsoft/Florence-2-base-ft` at `f6c1a25` (1141 bytes). |
| 92  | Text reading model | Decided | Agreed 2026-12-14: PaddleOCR PP-OCRv5 with the small v3 text finder (2.4 MB) and the Latin-script reader (7.9 MB), Apache-2.0: every line right on the trial screenshot, receipt, slide, sign and small text, and 40 of 40 lines on a full A4 page, 0.1 to 1.4 s on the CPU; the v5 text finder (88 MB) was 10 to 30 times slower and Florence-2 invented text on the page. |
| 93  | Which scripts text reading reads | Decided | Agreed 2026-12-14: one script per person, Latin (32 languages) by default, changed in settings and with the CLI; another script's reader downloads the first time anyone chooses it, and changing the script reads that person's library again in the background, the old text staying searchable meanwhile. |
| 94  | Where text reading runs | Decided | Agreed 2026-12-14: the CPU worker pool, as search by meaning and captions. |
| 95  | When text is read | Decided | Agreed 2026-12-14: in the background: on upload, and one low-priority job per person for the library, as captions. |
| 96  | How the read text is used | Decided | Agreed 2026-12-14: matched by library search after names and captions, and shown read-only in the details panel; the CLI gets `source text <id>`. |
| 97  | Where the text reading models come from | Decided | Agreed 2026-12-14: the ONNX files from `monkt/paddleocr-onnx` at `7b02d0a`, pinned by SHA-256, with the Apache-2.0 `LICENSE` from PaddlePaddle's GitHub at `5cf9233` (11376 bytes, SHA-256 `3840c5c0…`). |
| 98  | Text reading in the browser | Decided | Agreed 2026-12-14: no, server only. |
| 99  | Generative fill model | Decided | Agreed 2026-12-14: Kandinsky 2.2 inpaint (`kandinsky-community/kandinsky-2-2-prior` at `9fc51ad` and `kandinsky-community/kandinsky-2-2-decoder-inpaint` at `db790ad`, Apache-2.0). In the trial on the RTX 3080 it fitted only with model CPU offload: 3.3 GB peak, 7 to 9 s at 512, 10 to 11 s at 768 and 15 to 16 s at 1024 with 50 steps; filling with a prompt worked, "remove" prompts gave a flat colour. |
| 100 | Generative fill engine | Decided | Agreed 2026-12-14: exported to ONNX and run on ONNX Runtime in the GPU worker, as every other AI tool; the prior, decoder and scheduler steps written in TypeScript. A short export trial comes first; if the export fails, this decision is reopened. |
| 101 | How generative fill shares the graphics card | Decided | Agreed 2026-12-14, after the WebGPU measurement: one graph on the card at a time; the UNet takes 6,220 MiB (about 6.5 GB) on WebGPU, so a fill job holds the GPU alone while it runs and other GPU jobs wait for it, up to about a minute. (First agreed as about 3.5 GB, which the measurement disproved.) |
| 102 | What part of the picture is filled | Decided | Agreed 2026-12-14: a square crop around the painted area, scaled to 768 and pasted back, as Object removal does with LaMa. |
| 103 | Generative fill steps | Decided | Agreed 2026-12-14: 50, as the trial ran. |
| 104 | How generative fill is used | Decided | Agreed 2026-12-14: a Generative fill step: the area painted with the shared mask tools, a prompt, the result as an AI layer, with a seed and "Try again"; the CLI gets the same options. |
| 105 | Generative fill in the browser | Decided | Agreed 2026-12-14: no, server only. |
| 106 | Generative fill GPU backend | Decided | Agreed 2026-12-14: WebGPU, as every other AI tool, with the MoVQ encoder and decoder on the CPU (they ran out of graphics memory on WebGPU at 768); about 55 s per 768 fill. Chosen over ONNX Runtime's CUDA backend (10.9 s, 5.3 GB, NVIDIA only, a new dependency). |
| 107 | Where the generative fill files come from | Decided | Agreed 2026-12-14: a release asset set on the public `otissv/lemonify` GitHub repo (release `models-kandinsky-1`), as decisions 61, 67 and 72, pinned by URL and SHA-256; the UNet's weights are split into two files under GitHub's 2 GiB limit per asset; the user publishes it. |
| 108 | Generative fill came out as noise on the graphics card | Decided | Agreed 2026-12-17: replace `unet.onnx` with a rebuilt graph file, its first convolution padded from 9 to 12 input channels with zeros and the timestep sine and cosine in fp32, pinned in the catalogue; the weights files stay as they are; the user publishes it as a release asset. Measured 2026-12-17 on the RTX 3080 (ONNX Runtime 1.31.1, WebGPU): of the UNet's 442 heavy nodes run alone, only the first convolution (9 channels in) was wrong, 120% off the CPU in fp16 and fp32 at every size tried; padded to 10, 11, 12 or 16 channels it was within 0.11%. The sine and cosine were 6 to 9% off in fp16 and exact in fp32. Chosen over rewriting the graph when the server loads it and running that convolution on the CPU. |

## Generative fill build

Checklist for decisions 99 to 105.

- [x] ONNX export trial (decision 100), `.tools/model-trials/generative-fill/export.py`: text encoder, prior and UNet in fp16 (1.33, 1.96 and 2.39 GB), MoVQ encoder and decoder in fp32 (105 and 154 MB), within 0.2 to 0.34% of PyTorch; the fill at 768 with 50 steps matched the PyTorch trial in 10.9 s on CUDA. The card peaked at 8.2 GB with about 2.9 GB held by other processes.
- [x] Graphics memory on WebGPU in Node, one graph at a time (decisions 101 and 106), `.tools/model-trials/generative-fill/webgpu-memory.mjs`: text encoder 1,452 MiB and 0.15 s, prior 1,975 MiB and 0.1 s a step, UNet 6,220 MiB and 0.52 s a step, each freed on release; the MoVQ encoder ran out of memory on WebGPU at 768, so MoVQ runs on the CPU: 6.5 s to encode and 15.3 s to decode. About 55 s per 768 fill.
- [x] Publish the five graphs, `clip_mean`, `clip_std` and the blank-picture embedding, with the Apache-2.0 licence, and pin them in a catalogue by URL and SHA-256 (decision 6): release `models-kandinsky-1`, pinned in `src/lib/ai/generative-fill-models.json` with CLIP's `vocab.json` and `merges.txt` from the prior's repository at `9fc51ad`.
- [x] CLIP tokenizer, and the prior (UnCLIP) and decoder (DDPM) schedulers in TypeScript, checked against diffusers' numbers: the tokenizer gives the Hugging Face library's ids for 13 prompts, and the schedulers its steps to float32 rounding.
- [x] Engine in the GPU worker: prior, then the decoder, one graph on the card at a time; 50 steps (decision 103); a square crop around the painted area at 768, pasted back (decision 102); seeded. Other engines free their graphics memory before a fill runs (decision 101). A full fill on the CPU took 8.3 minutes in the process test.
- [x] Generative fill step: the shared mask tools, a prompt, the result as an AI layer, a seed and "Try again" (decision 104); server only (decision 105).
- [x] CLI with the same options, registered in `parity.ts`: `document step generative-fill`.
- [x] Docs: a generative fill page, the CLI guide, the README and credits (none needed: Apache-2.0, like LaMa, and the credits list only CC BY models).
- [x] Checked in the website and the CLI on the tiger document, 2026-12-15: the website filled a painted area on the CPU after "not enough graphics memory", with the result live as a "Generative fill" layer and "Try again" showing its seed; the CLI filled `--rect 20,120,100,60` with seed 42, printed that the model ran on the CPU, and added the layer.
- [x] Rebuild `unet.onnx` (decision 108): the first convolution padded to 12 input channels and the timestep sine and cosine in fp32, by `.tools/model-trials/generative-fill/repair.py`, which `export.py` applies to a new export; 1,429,388 bytes, within 0.05% of PyTorch on the CPU (the graph it replaces: 0.09%).
- [x] Checked the rebuilt UNet on the RTX 3080 with `pnpm compare:fill-devices`, 2026-12-17 (decision 108): all 50 decoder steps ran on the card, the sampled ones 1.2 to 4.6% from the CPU (63% before), and the picture around the area came back within 7.5 of 255.
- [x] Pin the new `unet.onnx` in the catalogue by URL, SHA-256 and size, as the `models-kandinsky-2` release (decisions 107 and 108).
- [x] The user published `.tools/model-trials/generative-fill/release-2` (`unet.onnx` and `EXPORT.md`) as the `models-kandinsky-2` release of `otissv/lemonify`, 2026-12-17; the asset's SHA-256 and size match the catalogue (decisions 107 and 108).
- [x] Docs: the generative fill page and the release's `EXPORT.md` describe the rebuilt graph (decision 108).

## Text reading build

Checklist for decisions 92 to 98.

- [x] Catalogue pinned by URL and SHA-256 (decisions 6 and 97), 11 scripts (Latin, English, Chinese and Japanese, Cyrillic, Greek, Arabic, Devanagari, Korean, Tamil, Telugu, Thai): `detection/v3/det.onnx` (2429873 bytes, `ee40e800…`), and per script its `rec.onnx` and `dict.txt` (Latin: 7862832 bytes, `614ffc2d…`; `dict.txt` `3c0a8a79…`), with PaddlePaddle's Apache-2.0 `LICENSE` (11376 bytes, `3840c5c0…`).
- [x] Text reading engine in the CPU worker pool (decision 94): find lines at full size, read each line, CTC decoding with the script's dictionary, lines below a confidence threshold left out. `OnnxTextReadingEngine`; the process test reads "Café crème 3,20" and "Straße geöffnet" exactly.
- [x] Script setting per person, Latin by default (decision 93): Account > Text in pictures… and `source text-script [<script>]`; changing it reads the library again in the background.
- [x] Storage: `source_texts` (the text of each picture with the script it was read in, deleted with the picture) and `user_text_scripts`.
- [x] Background job on picture add, and one job per person for the existing library (decision 95): `read-text`.
- [x] Uses: library search after names and captions; read-only text in the details panel; CLI `source text <id>` (decision 96), registered in `parity.ts` (`TEXT_COMMANDS`).
- [x] Docs: [text reading](text-reading.md), the CLI guide, the README and search by meaning.
- [x] Checked in the website and the CLI on the library, 2026-12-14: 121 pictures read by the CPU worker with no failures, in English and then again in Latin after the script changed. The library is mostly plain gradients, so most have no text. A test upload of the trial settings screenshot read all six lines exactly on both, and "authentication" found it by its text on both. The script dialog lists the 11 scripts. The test upload was deleted afterwards.

## Captions build

Checklist for decisions 85 to 91.

- [x] Catalogue entry pinned by URL and SHA-256 (decisions 6 and 91): `src/lib/ai/caption-models.json`, with `vision_encoder.onnx` (366549825 bytes, SHA-256 `d67258cd…`), `embed_tokens.onnx` (157560044 bytes, `90cae3de…`), `encoder_model.onnx` (173380723 bytes, `cb0bccc2…`), `decoder_model_merged.onnx` (388421753 bytes, `5207affa…`), `tokenizer.json` (2297961 bytes, `d69dcdb2…`) and Microsoft's MIT `LICENSE` (1141 bytes, `c2cfccb8…`).
- [x] Caption engine in the CPU worker pool (decision 86): 768 × 768 bicubic input with ImageNet mean and std, short-caption prompt with its ids pinned (decision 87), merged decoder with its cache, greedy decoding with the first token forced, no repeated run of 3 tokens, at most 60 tokens, as the trial measured; "unanswerable" is kept as no caption. Our byte-level BPE reader (`byte-level-decoder.ts`) decodes the ids; the process test checks the pinned prompt ids read back as the prompt.
- [x] Storage: `source_captions`, one row per picture with who wrote it (model or person), deleted with the picture (decision 89).
- [x] Background job on picture add, and one job per person for the existing library at startup and daily (decision 88); the library loop is shared with search by meaning.
- [x] Editing: a person's caption replaces the row and the model only adds rows, so it is never overwritten (decision 89).
- [x] Uses: alt text on exports and workflow outputs in XMP (IPTC Alt Text and Dublin Core description); library search matches captions after names and before meaning (decision 90).
- [x] CLI: `source caption <id> [<text>]`, registered in `parity.ts` (`CAPTION_COMMANDS`).
- [x] Website: the caption shown with who wrote it, and editable, in the library's details panel; live through `captions.changed`.
- [x] Docs: [captions](captions.md), the CLI guide, the README and search by meaning.
- [x] Checked in the website and the CLI on the library, 2026-12-14: 121 pictures captioned by the CPU worker with no failures; golden-gate.jpg reads "A large bridge over a body of water." written by the model on both; "large bridge water" finds it first by its caption on both, then sky-selection.png by meaning.

## Search by meaning build

Checklist for decisions 77 to 84.

- [x] Catalogue entry for SigLIP 2 base pinned by URL and SHA-256 (decisions 6 and 77): `src/lib/ai/search-models.json`, with `tokenizer.json` (34363039 bytes, SHA-256 `cb9140fa…`) and big_vision's Apache 2.0 `LICENSE` at commit `7f662ce` (11356 bytes, SHA-256 `43070e2d…`).
- [x] pgvector migration: `CREATE EXTENSION vector` and a table of `vector(768)` per picture and model, deleted with the picture (decision 79); `compose.yaml` runs `pgvector/pgvector:pg18`, which the test databases use too.
- [x] Search engine in the CPU worker pool: picture and text models (decision 78), with our own reader of Gemma's `tokenizer.json` (`bpe-tokenizer.ts`), checked against the Hugging Face library's ids for 15 texts.
- [x] Background job on picture add, and one job for the existing library; waiting count on the library page (decision 80).
- [x] Server search: name matches first, then meaning, within 0.03 of the best, at most 50 (decisions 81 and 82); library-page-todo decision 7 updated. Margin checked 2026-12-14 on the 44 library pictures and 20 trial searches: specific searches keep 1 to 6 pictures with a clear gap below them, searches with no match keep 12 to 15 near-ties; 0.03 kept.
- [x] "More like this" in a picture's actions (decision 83).
- [x] CLI: `source search <text>` and `source similar <id>`, registered in `parity.ts`.
- [x] Website: the library search box and "More like this".
- [x] Docs: [search by meaning](search-by-meaning.md), the CLI guide and the README.
- [x] Checked in the website and the CLI on the library, 2026-12-14: 75 waiting pictures worked out by the CPU worker with the count updating; "a red bridge in fog" finds only `golden-gate.jpg` on both; "More like this" on the tiger puts its depth maps and masks first on both.

## Low-light enhance build

Checklist for decisions 71 to 76.

- [x] Release `models-cidnet-1` on `otissv/lemonify` with the ONNX export, the MIT licence and the export note (decision 72), published 2026-12-14: `cidnet_generalization_fp32.onnx` (7979066 bytes, SHA-256 `18dc8f9d…`), `LICENSE` (1068 bytes, SHA-256 `e0cf0687…`).
- [x] Catalogue entry pinned by URL and SHA-256 (decision 6): `src/lib/ai/low-light-models.json`.
- [x] Low-light engine on the server on the shared 512 × 512 tiles with a 32 px overlap (decision 73), CPU fallback (decision 49).
- [x] Low-light AI step with Strength drawn over the kept result (decision 75), step mask; no Brightness (decision 76).
- [x] Browser runtime on WebGPU under decision 7's switch (decision 74), on `browser-tiled-model.ts`.
- [x] CLI: `document step add --ai low-light` and `ai catalogue low-light`; no new service method, so no parity entry.
- [x] Website: step options and workflow options (Model and Strength).
- [x] Docs: [low-light enhance](low-light.md), the CLI guide and the README.
- [x] Server run on the GPU and browser run on WebGPU: the GPU process test passed on WebGPU; in the website, the step ran on the server, ran in the browser on WebGPU (model fetched from `/api/onnx-models/cidnet-generalization/…`), and Strength changed the picture with no new run.

## Deblur build

Checklist for decisions 65 to 70.

- [x] Release `models-restormer-1` on `otissv/lemonify` with both ONNX exports, the MIT licence and the export note (decision 67), published 2026-12-13: `restormer_motion_512_fp32.onnx` (105575093 bytes, SHA-256 `2dfe292f…`), `restormer_defocus_512_fp32.onnx` (105575093 bytes, SHA-256 `6519310d…`), `LICENSE` (1090 bytes, SHA-256 `2b937765…`).
- [x] Catalogue entries pinned by URL and SHA-256 (decision 6): `src/lib/ai/deblur-models.json`, one model for each blur, each in its own folder.
- [x] Deblur engine on the server: 512 × 512 tiles with a 32 px overlap, blended (decision 68), CPU fallback (decision 49). The tiling is Denoise's, now shared as `src/lib/ai/image-tiles.ts`.
- [x] Deblur AI step with Blur (Motion or Focus) and Strength drawn over the kept result (decisions 66 and 70), step mask. Strength is the kept result drawn through a mask with no steps and density 100 − Strength.
- [x] Browser runtime on WebGPU under decision 7's switch (decision 69), on Denoise's square-by-square runner, now shared as `browser-tiled-model.ts`.
- [x] CLI: `document step add --ai deblur` and `ai catalogue deblur`; no new service method, so no parity entry.
- [x] Website: step options and workflow options (Blur and Strength).
- [x] Docs: [deblur](deblur.md), the CLI guide and the README.
- [x] Server run on the GPU and browser run on WebGPU: the GPU process test passed on WebGPU; in the website, Motion ran on the server, Focus ran in the browser on WebGPU (model fetched from `/api/onnx-models/restormer-defocus/…` and cached), a server run with too little free graphics memory ran on the CPU and said so (decision 49), and Strength changed the picture with no new run.

## Remove background build

Checklist for decisions 1 to 10, built in one change (decision 10). Model: BiRefNet lite, `onnx-community/BiRefNet_lite-ONNX` at commit `de15b22`, `onnx/model_fp16.onnx` (114.5 MB, float32 input `input_image` [1,3,1024,1024] normalised with ImageNet mean and std, output `output_image` [1,1,1024,1024] logits that need a sigmoid). On this machine's CPU it takes about 26 s per image.

- [x] Credits reworked to decision 8 (decision 9): Credits page and `credits` command list only CC BY 4.0 models; no licence shown elsewhere.
- [x] ONNX model catalogue (`onnx-models.json`): files and licence file pinned by SHA-256, downloaded on first use (decision 6).
- [x] `OnnxEngine` behind `AiEngine` on onnxruntime-node, WebGPU by default (decision 2); matte pre- and post-processing shared with the browser.
- [x] Remove background in the AI tool registry with mask output; a GPU job that makes the matte, saves it to the library and adds it to the layer's mask as an image part (decision 5), shared with Color Range's placement.
- [x] CLI command (`document step remove-background`) and parity entries.
- [x] Website: Remove background on a pixel layer and in the mask options.
- [x] Browser runtime on onnxruntime-web and WebGPU (decision 4), model kept in the browser after its first download.
- [x] Server or Browser switch (Edit > AI tools), global and per tool, kept in this browser, Browser greyed out without WebGPU (decision 7).
- [x] Docs: [remove background](remove-background.md), the CLI guide and the README.
- [x] Server run on this machine's GPU (RTX 3080, WebGPU): about 8 s for a 600 × 400 picture.
- [x] VRAM measured on 2026-12-08: the Node process holding BiRefNet lite on the RTX 3080 used 4637 MiB after a run, against the 1 to 2 GB estimate (decision 1). The model stays loaded in the worker after it runs.
- [x] Browser run on WebGPU: BiRefNet lite fails in the browser (680 deformable-attention nodes have no WebGPU kernel and run out of WebAssembly memory). Replaced by decision 11.
- [x] ISNet general-use in the browser (decision 11): catalogue entry pinned by SHA-256 with its licence file, served to the browser by `GET /api/onnx-models/<name>` from the server's checked copy (GitHub release downloads have no CORS), the server keeps BiRefNet lite. Tested in Playwright's WebGPU browser: fully on WebGPU, 300 ms per picture at 1024 × 1024 on the Intel iGPU.

## Click to select build

Checklist for decisions 12 to 15. Model inputs: `pixel_values` [1,3,1024,1024] (longest side scaled to 1024, padded, ImageNet mean and std); decoder `input_points` [1,1,n,2], `input_labels` int64 [1,1,n] (1 add, 0 remove), `input_boxes` [1,b,4] in 1024 space, with `image_embeddings.0` to `.2` from the encoder; outputs `pred_masks` [1,1,3,256,256] logits and `iou_scores`, the best of three kept.

- [x] Catalogue entries for the encoder and decoder files with their `.onnx_data` and the licence file, pinned by SHA-256 (decision 6): `src/lib/ai/segment-models.json`.
- [x] Server: `SegmentEngine` keeps the encodings of the last four pictures, by a fingerprint of their pixels, and decodes each set of clicks on its own (decision 13); previews are `ai-mask-preview` jobs kept as `mask-preview` renders.
- [x] Browser: the same model on onnxruntime-web and WebGPU, sharing pre- and post-processing with the server; the model's files are served by `GET /api/onnx-models/<name>/<file>`.
- [x] Apply saves the result to the library and adds it to the layer's mask as an image part (decision 14).
- [x] CLI command `document step click-select` with `--point`, `--exclude` and `--box`, and parity entries (decision 15).
- [x] Website: click, Alt-click and drag a box on the canvas, with Apply, Undo last click and Clear clicks (decision 15).
- [x] Docs: [click to select](click-select.md), the CLI guide and the README.
- [x] Real model run by the process test (`src/server/ai/segment-engine.process.test.ts`) on the server's GPU (`LEMONIFY_ONNX_DEVICE=webgpu`, 3/3 passed).
- [x] Checked on a real photo on the server and in the browser (2026-12-11, a 330 × 220 tiger photo: one click selected the whole tiger, legs and tail included, the same on both).

## Object removal build

Checklist for decisions 16 to 20. Model inputs: `image` float32 [1,3,512,512] RGB in 0 to 1, `mask` float32 [1,1,512,512] with 1 where the area is filled; output `output` float32 [1,3,512,512] in 0 to 255.

- [x] Catalogue entry for `lama_fp32.onnx` and its licence file, pinned by SHA-256 (decision 6).
- [x] Crop around the painted area with a margin, scaled to 512 and back, the fill blended into the area only (decision 20); shared by the server and the browser.
- [x] Server: an engine that runs LaMa in the GPU worker, as an AI job.
- [x] Browser: the same model on onnxruntime-web and WebGPU, under decision 7's switch (decision 17).
- [x] Apply saves the filled area to the library and adds it as a new pixel layer above the layer (decision 19).
- [x] CLI command `document step remove-object` taking the area as a mask image or rectangles, and parity entries (decision 18).
- [x] Website: the Object removal layer tool, a brush with its own size, Undo and Clear on the canvas, then Apply (decision 18).
- [x] Docs: [object removal](object-removal.md), the CLI guide and the README.
- [x] Real model run by the process test (`src/server/ai/inpaint-engine.process.test.ts`) on the server's GPU (`LEMONIFY_ONNX_DEVICE=webgpu`, 1/1 passed) and on the CPU.
- [x] Checked on a real photo on the server and in the browser (2026-12-11, the 330 × 220 tiger photo: a tree stump painted over was filled with grass and ground on the server in about 9 s including the job, and part of the stone wall with greenery in the browser on WebGPU in about 15 s including the first model load; each added an "Object removal" layer just above the photo).

## Depth map build

Checklist for decisions 21 to 24. Model input: `pixel_values` float32 [1,3,h,w], RGB normalised with mean [0.485, 0.456, 0.406] and standard deviation [0.229, 0.224, 0.225]; output `predicted_depth` float32 [1,h,w], larger nearer.

- [x] Catalogue entry for `model_fp16.onnx` and its licence, pinned by SHA-256 (decision 6).
- [x] Resize to 518 on the long side in multiples of 14, normalise, and scale the depth back to the layer's size as greys, near white (decision 24); shared by the server and the browser.
- [x] Server: the engine runs it in the GPU worker as an `ai-mask` job, adding the depth as an image part in the layer's mask (decision 23).
- [x] Browser: the same model on onnxruntime-web and WebGPU, under decision 7's switch (decision 22).
- [x] CLI command `document step depth-map` and parity entries; Remove background and Depth map share `OnnxMaskService`.
- [x] Website: Depth map in Add to mask, as Remove background is.
- [x] Docs: [depth map](depth-map.md), the CLI guide and the README.
- [x] Real model run by the process test (`src/server/ai/onnx-engine.process.test.ts`) on the server's GPU (`LEMONIFY_ONNX_DEVICE=webgpu`, 4/4 passed), which also checked the pinned licence file.
- [x] Checked on a real photo on the server and in the browser (2026-12-11, the 330 × 220 tiger photo: on a hiding mask, the depth part showed the tiger and the near ground and hid the far wall and grass, about 2 s on the server including the job and 11 s in the browser on WebGPU including the first 50 MB model download; the same mask both ways).

## Portrait focus build

Checklist for decisions 25 to 30.

- [x] Portrait focus as its own step kind, with its settings (focus, blur strength, depth of field) and its saved depth, and a `DocumentChange` that adds it (decisions 25 and 27).
- [x] Adding the step works out the depth with the Depth map model on the server's GPU as a job, or in the browser under decision 7's switch, and saves it to the library once (decisions 25 and 28).
- [x] The depth is kept with the step instead of in the library (decision 25, changed 2026-12-12; library page decision 13), in a store of its own like painted strokes (decision 40), on the website and the CLI, and [Portrait focus](portrait-focus.md) and the [layer pipeline](layer-pipeline.md) say so.
- [x] Graded blur by distance from the focus in the core renderer, used by previews and exports, never running the model (decision 26).
- [x] CLI command to add the step and set its focus, strength and depth of field, and parity entries (decision 27).
- [x] Website: Portrait focus in the AI menu; its options with Blur strength, Depth of field and a typed focus depth; clicking the canvas picks the focus (decision 27).
- [x] Not offered in workflows (decision 29).
- [x] "The depth is out of date" with Work out again, on the website and as a CLI command (decision 30).
- [x] Docs: a portrait focus page, the CLI guide and the README.
- [x] Real model and blur run by the process test (`src/server/ai/onnx-engine.process.test.ts`) on the server's GPU (`LEMONIFY_ONNX_DEVICE=webgpu`, 1/1 passed) and on the CPU.
- [x] Checked on a real photo (the tiger, 330 × 220) on the server and in the browser: adding the step, the blur, the Focus tool, the out-of-date notice and Work out again.

## Sky selection build

Checklist for decisions 31 to 34. Model input: `input.1` float32 [1,3,320,320], RGB normalised with mean [0.485, 0.456, 0.406] and standard deviation [0.229, 0.224, 0.225]; the first output is the sky, 0 to 1, larger for sky.

- [x] Catalogue entry for `skyseg.onnx` and its licence, pinned by SHA-256 (decision 6).
- [x] Stretch to 320 × 320, normalise, and scale the mask back to the layer's size as greys, sky white (decision 34); shared by the server and the browser.
- [x] Server: the engine runs it in the GPU worker as an `ai-mask` job, adding the sky as an image part in the layer's mask (decision 33).
- [x] Browser: the same model on onnxruntime-web and WebGPU, under decision 7's switch (decision 32).
- [x] CLI command `document step sky-selection` and parity entries, through `OnnxMaskService` as Remove background and Depth map are.
- [x] Website: Sky selection in Add to mask, as Depth map is.
- [x] Docs: [sky selection](sky-selection.md), the CLI guide and the README.
- [x] Real model run by the process test (`src/server/ai/onnx-engine.process.test.ts`) on the server's GPU (`LEMONIFY_ONNX_DEVICE=webgpu`, 1/1 passed), which also checked the pinned licence file.
- [x] Checked on a real photo on the server and in the browser (2026-12-12, the 1280 × 800 Golden Gate photo: on a hiding mask, the sky part showed the sky and clouds and hid the bridge, its cables and the land, about 4 s on the server including the job and 8 s in the browser on WebGPU including the first 168 MB model download; the same mask both ways).

## Denoise build

Checklist for decisions 35 to 39. Model input: `input` float32 [1,3,512,512], RGB in 0 to 1 with no normalisation; output the denoised tile, the same shape.

- [x] Catalogue entry for `scunet_color_real_psnr_512.onnx` and its licence, pinned by SHA-256 (decision 6).
- [x] Denoise as an AI step tool whose output is a picture, as Upscale is (decision 36), with only the model as its setting (decision 39).
- [x] 512 × 512 tiles with a 32 px overlap, blended where they overlap (decision 37); shared by the server and the browser.
- [x] Server: the engine runs it in the GPU worker as an AI step job.
- [x] Browser: the same model on onnxruntime-web and WebGPU, under decision 7's switch (decision 38).
- [x] CLI and parity entries, as Upscale has.
- [x] Website: Denoise in the Tools panel's AI group, beside Upscale.
- [x] Docs: a denoise page, the CLI guide and the README.
- [x] Real model run by a process test on the server's GPU.
- [x] Checked on a real photo on the server and in the browser.

## Face restoration build

Checklist for decisions 41 to 45. Model input: `input` float32 [1,3,512,512], RGB scaled to -1 to 1, a face aligned to the FFHQ 512 five-point template; output the first output (`2701`), the same shape and range. YuNet input: `input` float32 [1,3,640,640], BGR 0 to 255, the picture letterboxed; outputs `cls`, `obj`, `bbox` and `kps` at strides 8, 16 and 32.

- [x] Catalogue entries for `RestoreFormer_PP.onnx` and `face_detection_yunet_2023mar.onnx` and their licences, pinned by SHA-256 (decision 6).
- [x] Face finding shared by the server and the browser: faces scoring 0.5 or more (decision 43), a box lying mostly inside a higher-scoring one dropped.
- [x] Alignment to 512 px and blending back with a 40 px soft edge (decision 42), with Strength (decision 45).
- [x] Face restoration as an AI step tool whose output is a picture (decision 42).
- [x] Server: the engine runs it in the GPU worker as an AI step job.
- [x] Browser: the same models on onnxruntime-web and WebGPU, under decision 7's switch (decision 44).
- [x] CLI and parity entries, as Denoise has.
- [x] Website: Face restoration in the Tools panel's AI group, with its Strength control.
- [x] Docs: a face restoration page, the CLI guide and the README.
- [x] Real models run by a process test on the server's GPU.
- [x] Checked on a real photo on the server and in the browser.

## Person selection build

Checklist for decisions 46 to 49. Model input: `input_image` float32 [1,3,1024,1024], RGB scaled to 0 to 1 and normalised with ImageNet mean and std, the picture stretched (the model refuses any other size); output `output_image`, logits, through a sigmoid. Loaded on WebGPU after `narrowWideSplits`, as BiRefNet lite.

- [x] Tests first, for every item below.
- [x] Catalogue entry for `model_fp16.onnx` with BiRefNet's licence file, pinned by SHA-256 (decision 6), `runsOn` server only (decision 48).
- [x] Person selection as a mask part: people white and the rest black, saved to the library once (decision 47), with the shared matte work in `src/lib/ai/matte.ts`.
- [x] Server: runs in the GPU worker as an AI job, as Sky selection.
- [x] Decision 7's switch does not offer Browser for Person selection (decision 48).
- [x] CLI and parity entries, as Sky selection has.
- [x] Website: Person selection beside Sky selection in the mask tools.
- [x] Docs: a person selection page, the CLI guide and the README.
- [x] Each ONNX model's graphics memory need in the catalogue, measured at its peak (decision 49).
- [x] The Vulkan memory budget read with `vulkaninfo` before a model loads on WebGPU; the CPU when the need does not fit (decision 49).
- [x] Vulkan's out-of-memory error caught and that picture run again on the CPU, for every ONNX tool (decision 49).
- [x] Progress and the log say when a tool ran on the CPU (decision 49).
- [x] `vulkan-tools` in the README's requirements.
- [x] Real model run by a process test on the server's GPU.
- [x] Checked on a real photo in the browser.

## Face selection build

Checklist for decisions 50 to 54. Model input: `input` float32 [1,3,640,640], BGR planes from 0 to 255, the picture fitted top left without stretching (`detectorInput` in `src/lib/ai/face-restore.ts`); outputs `cls`, `obj`, `bbox` and `kps` at strides 8, 16 and 32.

- [x] Tests first, for every item below.
- [x] Catalogue entry reusing the pinned YuNet file and its licence file (decisions 6 and 50).
- [x] Faces found on the whole picture and on overlapping 640 px and 320 px tiles, joined into one box per face (decision 51).
- [x] Face selection as a mask part: an ellipse 25% larger than each box with a soft edge, white on black, saved to the library once (decisions 52 and 53).
- [x] Server: runs in the GPU worker as an AI job, as Person selection, with the CPU fallback of decision 49.
- [x] Browser: runs on WebGPU under decision 7's switch (decision 54).
- [x] CLI and parity entries, as Person selection has.
- [x] Website: Face selection beside Person selection in the mask tools.
- [x] Docs: a face selection page saying how to blur faces with the Blur step, the CLI guide and the README.
- [x] Real model run by a process test on the server's GPU.
- [x] Checked on a real photo in the browser, with a Blur step over the faces.

## Saliency build

Checklist for decisions 55 to 59.

- [x] Tests first, for every item below.
- [x] Catalogue entry for U²-Net with its licence file (decisions 6 and 55).
- [x] GPU measurement: VRAM peak 700 MiB with U²-Net on the RTX 3080 (`gpuBytes` 768 MiB).
- [x] "Subject (AI)" in the Position control of Sharp's resize and crop, on the website and through the CLI's `position` option (decision 56).
- [x] The crop placed by Sharp's Attention inside the subject's box (decision 57).
- [x] U²-Net's matte kept for the picture before the step, as AI step results are; the resize reads it when it draws and runs again only when that picture changes (decision 59).
- [x] Server: runs in the GPU worker as an AI job, with the CPU fallback of decision 49.
- [x] Browser: runs on WebGPU under decision 7's switch (decision 58).
- [x] Parity entries and the schema.
- [x] Docs: a smart crop page, the CLI guide and the README.
- [x] Real model run by a process test.
- [x] Checked on a real photo in the browser, on the server and with WebGPU.

## Colourise build

Checklist for decisions 60 to 64.

- [x] Tests first, for every item below.
- [x] Our DDColor large export, its licence and how it was made, published as the `models-ddcolor-1` release of `otissv/lemonify` (decision 61).
- [x] Catalogue entry pinned to the release asset's URL and SHA-256, with its licence file (decisions 6 and 60).
- [x] Colourise AI step: picture's L at full size, model's a/b scaled up, step mask (decision 62).
- [x] Strength setting, 0 to 100%, applied without a new run (decision 64).
- [x] Server: runs in the GPU worker as an AI job, with the CPU fallback of decision 49 (`gpuBytes` from the 2378 MiB peak).
- [x] Browser: runs on WebGPU under decision 7's switch (decision 63).
- [x] CLI command, parity entries and the schema.
- [x] Docs: a Colourise page, the CLI guide and the README.
- [x] Real model run by a process test (CPU).
- [x] Checked on a real photo in the browser, on the server and with WebGPU.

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
| Deblur                      | Sharpens motion and focus blur                             | Shaky or slightly missed shots                                                    | Restormer (motion, defocus), NAFNet                   | MIT                  | Medium: 5.7 GB at 512 px tiles (measured)                                           |
| Colourise                   | Adds plausible colour to black-and-white photos            | Old family photos, archive scans                                                  | DDColor (tiny, large)                                 | Apache 2.0           | Small: 1 to 3 GB                                                                    |
| Face restoration            | Rebuilds the detail of small or damaged faces              | Old photos, group shots, heavily compressed images                                | RestoreFormer++, PMRF                                 | Apache 2.0; MIT      | Small: 1 to 3 GB (faces are worked at 512 px)                                       |
| Low-light enhance           | Brightens dark photos without blowing out the bright parts | Night and indoor shots                                                            | HVI-CIDNet, Retinexformer                             | MIT                  | Small: 1.3 GB at 512 px tiles (measured)                                         |

## Tools that make a selection (a mask) for later steps

A mask is a black-and-white picture of what is selected. These tools need a design first for how a mask feeds a later step, which the [editor pipeline plan](editor-pipeline-plan.md) leaves to the first such tool.

| Tool                      | What it does                            | What it is for                                                    | Open models                                             | Licence         | VRAM                                 |
| ------------------------- | --------------------------------------- | ----------------------------------------------------------------- | ------------------------------------------------------- | --------------- | ------------------------------------ |
| Click to select           | Selects an object from a click or a box | Applying any step to one object only                              | MobileSAM, EfficientSAM, SAM 2 tiny                     | Apache 2.0      | Tiny to Small: under 2 GB            |
| Person or portrait select | Selects the people, hair included       | Portrait edits, background blur                                   | BiRefNet portrait, MODNet                               | MIT; Apache 2.0 | Tiny (MODNet) to Small: 1 to 2 GB    |
| Depth map                 | Estimates how far away each pixel is    | Portrait focus (a fake shallow depth of field), fog, near and far | Depth Anything V2 Small (Small only)                    | Apache 2.0      | Small: about 1 GB                    |
| Face detection            | Finds the faces                         | Privacy blur, cropping to faces                                   | YuNet                                                   | MIT             | Tiny (the CPU is enough)             |
| Saliency (smart crop)     | Finds what draws the eye                | Cropping to many sizes without cutting off the subject            | U²-Net saliency                                         | Apache 2.0      | Small: about 700 MiB (measured)      |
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

- **Upscale's models.** Licences checked on 2026-12-08 and recorded in [Upscale model licences](#upscale-model-licences) below. The 9 that are not open or have no licence are removed. Credits were built for every model in `pnpm images models`, under the website's model picker and in [model credits](../doc/model-credits.md); to be reworked to decision 8 (decision 9).
- **Masks.** Built first, the traditional way, in the [masks to-do](masks-todo.md). A selection tool then makes the content of a mask.
- **Engine.** Chosen: ONNX Runtime on WebGPU (decision 2). Upscale stays on ncnn (decision 3).

## Upscale model licences

Checked on 2026-12-08 for every model in `src/lib/images/upscale-models.json`, from each model's source: the OpenComic AI models' `LICENSE_MODELS`, OpenModelDB's entry, or the upstream repository. Upscayl's four own models are byte-identical (same sha256) to models listed here, so they carry those models' licences.

| Model                                            | Licence                                             | Open?                 |
| ------------------------------------------------ | --------------------------------------------------- | --------------------- |
| `opencomic-ai-upscale-fast-v3`                   | CC BY 4.0 (OpenComic AI, Oleguer Llopart Mora)      | Open, credit required |
| `opencomic-ai-upscale-balanced-v3`               | CC BY 4.0 (OpenComic AI, Oleguer Llopart Mora)      | Open, credit required |
| `opencomic-ai-upscale-compact-v2`                | CC BY 4.0 (OpenComic AI, Oleguer Llopart Mora)      | Open, credit required |
| `opencomic-ai-upscale-lite-v2`                   | CC BY 4.0 (OpenComic AI, Oleguer Llopart Mora)      | Open, credit required |
| `opencomic-ai-upscale-v2`                        | CC BY 4.0 (OpenComic AI, Oleguer Llopart Mora)      | Open, credit required |
| `opencomic-ai-upscale-compact`                   | CC BY 4.0 (OpenComic AI, Oleguer Llopart Mora)      | Open, credit required |
| `opencomic-ai-upscale-lite`                      | CC BY 4.0 (OpenComic AI, Oleguer Llopart Mora)      | Open, credit required |
| `opencomic-ai-upscale`                           | CC BY 4.0 (OpenComic AI, Oleguer Llopart Mora)      | Open, credit required |
| `realcugan`                                      | MIT (bilibili Real-CUGAN)                           | Open                  |
| `realesr-animevideov3`                           | BSD-3-Clause (xinntao Real-ESRGAN)                  | Open                  |
| `realesrgan-x4plus`                              | BSD-3-Clause (xinntao Real-ESRGAN)                  | Open                  |
| `realesrgan-x4plus-anime`                        | BSD-3-Clause (xinntao Real-ESRGAN)                  | Open                  |
| `realesrnet-x4plus`                              | BSD-3-Clause (xinntao Real-ESRGAN)                  | Open                  |
| `waifu2x-models-cunet`                           | MIT (nagadomi waifu2x)                              | Open                  |
| `waifu2x-models-upconv`                          | MIT (nagadomi waifu2x)                              | Open                  |
| `4x-WTP-ColorDS`                                 | CC BY 4.0 (umzi-x-dead)                             | Open, credit required |
| `AI-Forever_x4plus`                              | BSD-3-Clause (ai-forever Real-ESRGAN)               | Open                  |
| `4xNomosWebPhoto_esrgan`                         | CC BY 4.0 (helaman)                                 | Open, credit required |
| `4xHFA2k`                                        | CC BY 4.0 (helaman)                                 | Open, credit required |
| `4xLSDIRCompactC3`                               | CC BY 4.0 (helaman)                                 | Open, credit required |
| `4xLSDIRplusC`                                   | CC BY 4.0 (helaman)                                 | Open, credit required |
| `4x_NMKD-Siax_200k`                              | WTFPL (nmkd)                                        | Open                  |
| `4xNomos8kSC`                                    | CC BY 4.0 (helaman)                                 | Open, credit required |
| `RealESRGAN_General_WDN_x4_v3`                   | BSD-3-Clause (xinntao Real-ESRGAN)                  | Open                  |
| `RealESRGAN_General_x4_v3`                       | BSD-3-Clause (xinntao Real-ESRGAN)                  | Open                  |
| `opencomic-ai-descreen-hard-fast-v4-preview`     | CC BY 4.0 (OpenComic AI, Oleguer Llopart Mora)      | Open, credit required |
| `opencomic-ai-descreen-hard-balanced-v4-preview` | CC BY 4.0 (OpenComic AI, Oleguer Llopart Mora)      | Open, credit required |
| `opencomic-ai-descreen-hard-fast-v3-256`         | CC BY 4.0 (OpenComic AI, Oleguer Llopart Mora)      | Open, credit required |
| `opencomic-ai-descreen-hard-balanced-v3-256`     | CC BY 4.0 (OpenComic AI, Oleguer Llopart Mora)      | Open, credit required |
| `opencomic-ai-descreen-hard-compact-v2`          | CC BY 4.0 (OpenComic AI, Oleguer Llopart Mora)      | Open, credit required |
| `opencomic-ai-descreen-hard-lite-v2`             | CC BY 4.0 (OpenComic AI, Oleguer Llopart Mora)      | Open, credit required |
| `opencomic-ai-descreen-hard-v2`                  | CC BY 4.0 (OpenComic AI, Oleguer Llopart Mora)      | Open, credit required |
| `opencomic-ai-descreen-hard-compact`             | CC BY 4.0 (OpenComic AI, Oleguer Llopart Mora)      | Open, credit required |
| `opencomic-ai-descreen-hard-lite`                | CC BY 4.0 (OpenComic AI, Oleguer Llopart Mora)      | Open, credit required |
| `opencomic-ai-descreen-hard`                     | CC BY 4.0 (OpenComic AI, Oleguer Llopart Mora)      | Open, credit required |
| `opencomic-ai-artifact-removal-balanced-v3-ps`   | CC BY 4.0 (OpenComic AI, Oleguer Llopart Mora)      | Open, credit required |
| `opencomic-ai-artifact-removal-quality-v3-ps`    | CC BY 4.0 (OpenComic AI, Oleguer Llopart Mora)      | Open, credit required |
| `opencomic-ai-artifact-removal-compact-v2`       | CC BY 4.0 (OpenComic AI, Oleguer Llopart Mora)      | Open, credit required |
| `opencomic-ai-artifact-removal-lite-v2`          | CC BY 4.0 (OpenComic AI, Oleguer Llopart Mora)      | Open, credit required |
| `opencomic-ai-artifact-removal-v2`               | CC BY 4.0 (OpenComic AI, Oleguer Llopart Mora)      | Open, credit required |
| `opencomic-ai-artifact-removal-compact`          | CC BY 4.0 (OpenComic AI, Oleguer Llopart Mora)      | Open, credit required |
| `opencomic-ai-artifact-removal-lite`             | CC BY 4.0 (OpenComic AI, Oleguer Llopart Mora)      | Open, credit required |
| `opencomic-ai-artifact-removal`                  | CC BY 4.0 (OpenComic AI, Oleguer Llopart Mora)      | Open, credit required |
| `1x_NMKD-Jaywreck3-Lite_320k`                    | WTFPL (nmkd)                                        | Open                  |
| `1x_NMKD-Jaywreck3-Soft-Lite_320k`               | WTFPL (nmkd)                                        | Open                  |
| `1x_JPEGDestroyerV2_96000G`                      | GPL-3.0-only (blackscout)                           | Open, copyleft        |
| `upscayl-standard-4x`                            | BSD-3-Clause; same file as realesrgan-x4plus        | Open                  |
| `upscayl-lite-4x`                                | BSD-3-Clause; same file as RealESRGAN_General_x4_v3 | Open                  |
| `high-fidelity-4x`                               | CC BY 4.0 (helaman); same file as 4xHFA2k           | Open, credit required |
| `digital-art-4x`                                 | BSD-3-Clause; same file as realesrgan-x4plus-anime  | Open                  |

Removed from the catalogue on 2026-12-08 as not open (CC BY-NC-SA 4.0): `remacri-4x`, `ultrasharp-4x`, `uniscale_restore_x4`, `1x-SaiyaJin-DeJpeg`. Removed as having no licence: `ultramix-balanced-4x`, `4xInt-RemAnime`, `unknown-2.0.1`, `1x_halftone_patch_060000_G`, `1x_wtp_descreenton_compact`.
