# Benchmarks

This page records measured performance of the editor so later changes can be compared against the same method. Each run states the machine, the browser, the engine and the exact procedure, because the numbers mean nothing without them. When the method changes, say how here, so runs stay comparable.

Benchmarks run on the Intel UHD Graphics 770, not the NVIDIA GeForce RTX 3080, because the NVIDIA is a lot more powerful.

## Painting frame rate in the browser engine

The browser engines have no fixed frame rate: they draw a picture only when something changes. What matters while painting is how many pictures reach the canvas per second while the pen moves, and how long after the pen lifts the picture is final. This benchmark measures both by counting the `ImageBitmap` draws that `frame-image.tsx` makes onto the canvas tiles; draws less than 4 ms apart count as one frame, since one frame is several tiles.

Since decision 41 of the browser preview to-do a picture reaches the canvas in a second way: while the picture changes and the view stays put, the engine draws the sharp tiles on its own canvas on the page, and no `ImageBitmap` is drawn for those frames. That canvas counts its frames up in its `data-frame` attribute, and `scripts/benchmarks/engine-fps.ts` counts each change of it as a frame beside the `ImageBitmap` draws. From the same change on it counts only what the document's canvas shows: a tile that is out of sight under the engine's canvas is not a frame, nor is the engine's canvas while it is out of sight, nor a picture drawn anywhere else on the page, such as a step's small picture, which the earlier runs did count. `settle` therefore ends at the last picture the canvas showed, not at the tiles drawn again about 150 ms after the picture rests. Runs before and after this change compare on `fps` and the gaps during a stroke; their `settle` figures do not compare.

### Method

The benchmark runs in the Playwright MCP Chromium against the dev server at http://localhost:4000. Before the page loads, an init script wraps `CanvasRenderingContext2D.prototype.drawImage` so that every draw of an `ImageBitmap` pushes `performance.now()` onto `window.__draws`:

```js
await page.addInitScript(() => {
  window.__draws = []
  const draw = CanvasRenderingContext2D.prototype.drawImage
  CanvasRenderingContext2D.prototype.drawImage = function (image, ...rest) {
    if (image instanceof ImageBitmap) window.__draws.push(performance.now())
    return draw.call(this, image, ...rest)
  }
})
```

The document is made by uploading a 2400×1600 PNG (a yellow-to-blue linear gradient drawn on a canvas in the page) from the library page, which opens it. Its pixel layer is selected in the sidebar and the Brush tool is chosen with default settings. Strokes are sent as synthetic pointer events from inside the page, one `pointermove` per animation frame, because driving the mouse through the MCP takes 60–130 ms per move and would measure the MCP rather than the editor. Each stroke is 160 moves, 5 px apart, starting at x = 100 and staying left of the floating tools panel; strokes that land on the panel add steps and can delete layers. After each stroke the script waits 1.5 s for the picture to settle. Thirty strokes are drawn on the same layer:

```text
async (page) => {
  const out = []
  for (let stroke = 0; stroke < 30; stroke++) {
    out.push(await page.evaluate(async (stroke) => {
      window.__draws = []
      const y0 = 300 + (stroke % 20) * 35
      const target = document.elementFromPoint(100, y0)
      const send = (type, x, y) => target.dispatchEvent(new PointerEvent(type, {
        bubbles: true, cancelable: true, composed: true, pointerId: 1,
        pointerType: 'mouse', isPrimary: true, clientX: x, clientY: y,
        buttons: type === 'pointerup' ? 0 : 1, button: 0,
        pressure: type === 'pointerup' ? 0 : 0.5,
      }))
      send('pointerdown', 100, y0)
      const start = performance.now()
      await new Promise((done) => {
        let move = 0
        const next = () => {
          move++
          send('pointermove', 100 + move * 5, y0 + Math.sin(move / 8) * 25)
          if (move < 160) requestAnimationFrame(next)
          else done()
        }
        requestAnimationFrame(next)
      })
      const end = performance.now()
      send('pointerup', 100 + 160 * 5, y0)
      await new Promise((r) => setTimeout(r, 1500))
      const frames = []
      for (const t of window.__draws) {
        if (frames.length === 0 || t - frames[frames.length - 1] > 4) frames.push(t)
      }
      const during = frames.filter((t) => t >= start && t <= end)
      const gaps = []
      for (let i = 1; i < during.length; i++) gaps.push(during[i] - during[i - 1])
      gaps.sort((a, b) => a - b)
      return {
        strokeMs: Math.round(end - start),
        fps: +(during.length / ((end - start) / 1000)).toFixed(1),
        medianGapMs: Math.round(gaps[gaps.length >> 1] ?? 0),
        maxGapMs: Math.round(gaps[gaps.length - 1] ?? 0),
        settleMs: Math.round(frames[frames.length - 1] - end),
      }
    }, stroke))
  }
  return out
}
```

The columns are: `fps`, frames during the stroke divided by the stroke's time; the median and longest gap between frames during the stroke; `settle`, the time from the last move to the last frame; and the stroke's own time. A stroke of 160 animation frames takes about 2.7 s at 60 Hz, so a longer stroke time means the main thread could not keep up with its own animation frames.

### Seeing it on screen

With `?debug=true` in the page address, the canvas shows a badge in its bottom left corner with how many pictures it showed in the last second and which engine drew them, for example `8 fps · WebGPU`. It counts each new picture the canvas is given, the same thing this benchmark counts, so the figure while painting matches the benchmark's. `?debug=false` hides it; either is kept in this browser until changed.

Under it a second badge says how long each step of drawing the canvas took, in milliseconds, on average over the last 30 draws, for example `sizes 0 · plan 1 · send 5 · check 0 · draw 1 · read back 14 · show 12 ms`. The steps are, in order: learning the size of each picture the plan draws from; working out what the engine is to draw; everything of the render outside the worker's own work, which is the request copied over, the wait for the worker and the frames coming back; the worker checking the request; the worker giving the GPU its passes; the GPU finishing them and the frames read back from the engine's canvas; and the page putting the frames on screen. The GPU's own time cannot be told from the read back without stopping to wait for it, which would slow what is measured, so the two are one step. Each timed draw is also sent to the page as a `lemonify:draw-timing` event whose `detail` holds the steps, so a script driving the page can collect them. Nothing is timed while debugging is off.

### Running it

`scripts/benchmarks/engine-fps.ts` runs this benchmark for both engines. It keeps its own log, `benchmarks/engine-fps.jsonl`, adding one line for each engine's run with the date and time, the commit, Chromium's flags, the WebGPU adapter, the WebGL renderer and every stroke's figures, and then prints a summary of the run it just did: the first, last and median frame rate, the slowest stroke and the longest settle. Runs 1 and 2 below were recorded by hand before the script existed; later runs are in the log, not on this page. It runs three targets: `/usr/bin/chromium` with WebGL 2 (no flags), the same Chromium with WebGPU (the flags of Run 2), and Playwright's own Firefox build with WebGL 2, since Firefox on Linux has no WebGPU and its WebGL is a different implementation from Chromium's, which is where the longest lag was seen. Playwright cannot drive an installed Firefox, only its patched build, which renders the same way. Firefox is given preferences that make it draw on the GPU whatever its block list says, name its real WebGL renderer instead of a generic one, and keep WebGPU off. The run stops with an error when the editor starts a different engine from the one asked for, or when the WebGL renderer is software (SwiftShader, llvmpipe) or a generic name, since then it measures the CPU rather than the engines. It signs in with the account in `LEMONIFY_BENCH_EMAIL` and `LEMONIFY_BENCH_PASSWORD`, taken from the environment, which `pnpm bench:engine-fps` fills from `.env` when that file exists, signing up first when the account does not exist, and makes a new document for each engine. The window is 1720×1325 and visible by default, because a headless Chromium may not use the GPU.

```sh
env LEMONIFY_BENCH_EMAIL=… LEMONIFY_BENCH_PASSWORD=… pnpm bench:engine-fps
```

After the strokes it paints two long drags, each for `--drag-seconds` (default 30), since a long continuous stroke can slow down on its own and the slowdown may show only after some seconds. The spread drag goes back and forth across the picture and down it; the scribble goes round and round over one patch about 200 px wide, crossing its own paint. A first look on WebGL 2 found the spread drag far slower than the scribble (5.8 against 29.6 fps over 8 seconds), so the cost grows with how much of the picture a stroke covers; the scribble is gated as well so that a fix for the spread drag cannot make scribbling worse.

The run passes its gate only when painting keeps up with the screen: every short stroke, and each drag as a whole and in its worst single second, must reach at least 95% of the screen's refresh rate: the standard rate (50, 60, 75, 90, 100, 120, 144, 165 or 240 Hz) nearest the page's own animation frame rate, measured before painting starts. The measured rate reads a few frames high or low from run to run (61–63 on a 60 Hz screen), and taking 95% of it raised the gate as high as 59.9. The gate is 114 fps on a 120 Hz screen and 57 on a 60 Hz one; the browser shows at most one picture per refresh, so no fixed figure higher than the screen's rate can be met. The worst second is the fewest frames in any one second of a drag, looked at every tenth of a second, so a slow patch shows even when the rest of it keeps up. Each engine's run is logged with the gate's figure and everything that fell below it, the summary lists them, and when either engine fails the command exits with an error.

The options are `--browser chromium|firefox|both` (default `both`), `--engine webgl2|webgpu|both` (default `both`; asking Firefox for WebGPU alone is refused), `--run strokes,spread,scribble` (the parts to paint, comma separated, in that order whatever order they are named in; default all three, and the gate checks only the parts painted), `--strokes <n>` (default 30), `--drag-seconds <s>` (default 30), `--url <url>` (default `http://localhost:4000`), `--chromium <path>`, `--headless` and `--log <path>` (default `benchmarks/engine-fps.jsonl`). Progress for each stroke goes to stderr.

### Run 1: 2026-12-04, WebGL 2, commit 87414b0

The machine was an Intel UHD Graphics 770 (ANGLE, Mesa, OpenGL ES 3.2) running Chromium 158 on Linux, under normal load. The engine was WebGL 2. WebGPU could not be measured, because this Chromium exposes `navigator.gpu` but returns no adapter, Playwright Firefox has no WebGPU and Playwright WebKit is not installed. The page's own animation frame rate, measured after the run, was 62 per second.

| Stroke | fps  | Median gap (ms) | Longest gap (ms) | Settle (ms) | Stroke time (ms) |
| ------ | ---- | --------------- | ---------------- | ----------- | ---------------- |
| 1      | 47.3 | 17              | 188              | 66          | 5261             |
| 2      | 35.7 | 25              | 104              | 50          | 5405             |
| 3      | 21.7 | 44              | 140              | 56          | 7380             |
| 4      | 12.8 | 18              | 1404             | 156         | 20403            |
| 5      | 11.9 | 80              | 629              | 70          | 13912            |
| 6      | 9.8  | 98              | 214              | 194         | 16049            |
| 7      | 6.7  | 15              | 471              | 58          | 26843            |
| 8      | 6.9  | 135             | 373              | 76          | 20742            |
| 9      | 6.6  | 113             | 487              | 125         | 23036            |
| 10     | 5.5  | 185             | 458              | 88          | 27121            |
| 11     | 4.6  | 212             | 689              | 93          | 27389            |
| 12     | 4.3  | 223             | 632              | 48          | 32888            |
| 13     | 3.8  | 241             | 723              | 188         | 32429            |
| 14     | 3.8  | 266             | 825              | 109         | 40805            |
| 15     | 3.2  | 285             | 598              | 166         | 32380            |
| 16     | 3.3  | 301             | 595              | 108         | 45826            |
| 17     | 53.5 | 16              | 68               | 54          | 3194             |
| 18     | 29.3 | 31              | 126              | 49          | 5463             |
| 19     | 19.5 | 48              | 185              | 42          | 7809             |
| 20     | 13.8 | 75              | 166              | 136         | 11514            |
| 21     | 11.5 | 62              | 250              | 51          | 12048            |
| 22     | 8.6  | 107             | 366              | 65          | 15731            |
| 23     | 7.8  | 129             | 312              | 46          | 17913            |
| 24     | 6.6  | 156             | 340              | 139         | 19575            |
| 25     | 6    | 163             | 380              | 71          | 21872            |
| 26     | 5.1  | 189             | 417              | 85          | 23997            |
| 27     | 4.9  | 210             | 257              | 108         | 32114            |
| 28     | 4.3  | 230             | 496              | 91          | 34315            |
| 29     | 4.1  | 244             | 541              | 128         | 36902            |
| 30     | 3.6  | 265             | 574              | 129         | 38613            |

The frame rate falls with every stroke on the layer, from about 50 fps on the first stroke to about 3 fps by the sixteenth, while the picture still settles 40–190 ms after the pen lifts. Stroke times grow at the same rate as the frame gaps, from 3–5 s to over 45 s for a stroke that takes 2.7 s at 60 Hz, so the main thread, not the GPU or the render worker, is what slows down. At the seventeenth stroke the rate went back to about 54 fps and then fell in the same way; the cause is not known yet. These figures measure frame rate during the stroke, which is a different measure from the 2–16 ms median render time recorded in section 11 of the [browser preview to-do](browser-preview-todo.md) for about 90 strokes, and they show that painting does not keep up once a layer has a few strokes.

### Run 2: 2026-12-04, WebGPU, commit 87414b0

The machine, browser and method were the same as Run 1, except that this run used the `playwright-webgpu` MCP server, which starts the same Chromium with `--enable-unsafe-webgpu`, `--enable-features=Vulkan,WebGPU`, `--ignore-gpu-blocklist` and `--use-webgpu-power-preference=default-low-power` (config in `~/.config/playwright-mcp/chromium-webgpu.json`). Without the last flag the default WebGPU adapter is the NVIDIA; with it, `navigator.gpu.requestAdapter()` returns `intel gen-12lp`. The editor's render worker reported the status `webgpu`, read by wrapping `Worker.prototype.onmessage` in an init script. The page's own animation frame rate after the run was 62 per second.

| Stroke | fps  | Median gap (ms) | Longest gap (ms) | Settle (ms) | Stroke time (ms) |
| ------ | ---- | --------------- | ---------------- | ----------- | ---------------- |
| 1      | 56.2 | 16              | 55               | 51          | 2849             |
| 2      | 36.5 | 26              | 83               | 43          | 4359             |
| 3      | 29.4 | 33              | 60               | 47          | 5373             |
| 4      | 24.2 | 41              | 92               | 44          | 6459             |
| 5      | 20.6 | 48              | 132              | 1472        | 7271             |
| 6      | 2.2  | 25              | 142              | -2777       | 3127             |
| 7      | 11.6 | 82              | 174              | 48          | 12278            |
| 8      | 9.2  | 104             | 278              | 84          | 13676            |
| 9      | 8.6  | 123             | 251              | 41          | 14467            |
| 10     | 8.9  | 102             | 322              | 128         | 16330            |
| 11     | 6.7  | 142             | 544              | 78          | 19389            |
| 12     | 7.2  | 116             | 451              | 44          | 17948            |
| 13     | 7.6  | 123             | 366              | 41          | 18066            |
| 14     | 5.9  | 151             | 389              | 99          | 19391            |
| 15     | 6.6  | 153             | 401              | 58          | 20884            |
| 16     | 6.4  | 147             | 594              | 453         | 32376            |
| 17     | 16.3 | 17              | 645              | 941         | 15193            |
| 18     | 18.7 | 15              | 465              | 105         | 11435            |
| 19     | 23.9 | 17              | 245              | 88          | 8828             |
| 20     | 20.4 | 51              | 117              | 60          | 8351             |
| 21     | 16.9 | 56              | 156              | 47          | 8599             |
| 22     | 11.8 | 72              | 230              | 123         | 13382            |
| 23     | 13.6 | 71              | 139              | 109         | 11192            |
| 24     | 11.6 | 82              | 192              | 116         | 13606            |
| 25     | 7.3  | 123             | 823              | 537         | 23633            |
| 26     | 0    | 0               | 0                | 210         | 7837             |
| 27     | 9.9  | 90              | 400              | 47          | 14302            |
| 28     | 8.2  | 97              | 871              | 94          | 26761            |
| 29     | 8.2  | 117             | 259              | 118         | 16974            |
| 30     | 7    | 144             | 290              | 86          | 21802            |

WebGPU falls in the same way as WebGL 2 but more slowly: about 56 fps on the first stroke, 20–30 fps by the fifth and 6–9 fps by the tenth to sixteenth, against about 5 and 3 fps for WebGL 2 at those strokes. Stroke times again grow with the frame gaps, so the main thread is still what slows down. As in Run 1 the rate recovered partway through, at the seventeenth stroke, and then fell again. Strokes 6 and 26 drew no frame during the stroke itself (stroke 6 settled before the pen lifted, so its settle time is negative), and strokes 5, 16, 17 and 25 took 0.45–1.5 s to settle; the cause of these is not known yet.

### Run 3: 2026-12-24, before and after the canvas reads from TanStack Query

This compares commit 6c6dc2b with the change of decision 10 of the [server data to-do](server-data-todo.md), which moved what the canvas draws from into the query cache. It was not run with `pnpm bench:engine-fps` but with the same way of counting frames in the Playwright MCP Chromium, on the development server: WebGL 2 on the Intel UHD Graphics 770, a 120 Hz screen, a new document with a 2400 × 1600 picture, and 30 strokes of 160 pen moves each on its layer. The heap is the JavaScript heap after a garbage collection. The figures do not compare with runs 1 and 2, whose strokes and way of counting were different.

| Of the 30 strokes   | Before | After |
| ------------------- | ------ | ----- |
| Median fps          | 119.1  | 116.8 |
| Mean fps            | 116.3  | 114.6 |
| Slowest stroke, fps | 59.5   | 97.6  |
| Median settle (ms)  | 282    | 278   |
| Heap before (MB)    | 26.6   | 31.7  |
| Heap after (MB)     | 31.1   | 37.7  |

Each is one run, and the machine was in use during the second, so a difference of 2 fps is within what varies from run to run. The first version of the change was slower, at a median of 103 to 110 fps over three runs: each part that shows a server picture made a query observer, and is drawn on every move of the pen. They read the query cache itself now. Before the first stroke the heap is 5.1 MB larger, measured after several documents had been opened in the same browser; it was 27.1 MB in the first run after the change. The 30 strokes added 4.5 MB before and 6.0 MB after.
