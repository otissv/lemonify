# Standard LUTs to-do

A list of what needs doing, not a plan. This lists 81 [LUTs](glossary.md) to be built, put together on 2026-12-19 from the looks that three applications ship: Photoshop's Color Lookup adjustment, Luminar Neo's Mood tool and Instagram's filters. The LUT feature they build on (LUTs in the library, the LUT step and LUT export) is in the [LUT to-do](lut-todo.md). None of the 81 is built yet.

## Decisions

| #   | Decision                             | Status             | Rule                                                |
| --- | ------------------------------------ | ------------------ | --------------------------------------------------- |
| 3   | How the set reaches a User's library | Decided 2026-12-19 | The Q-DDL LUTs ship with Lemonify as standard LUTs. |

## What is known about the sources

The combined list of the three applications has 119 LUTs: 38 in Photoshop, 41 in Luminar Neo and 40 in Instagram. No name appears in more than one application. Only 12 of Luminar Neo's 41 names could be found (5 of its 17 Creative LUTs, and 7 Portrait Toning names: 6 from Luminar 4 and Palm Springs from Luminar Neo); the names of its 8 Cinematic Toning and 10 Cross Processing LUTs, and of 12 more Creative LUTs, are only in its **Choose LUT** menu. That leaves 90 named LUTs, of which 9 were dropped as near-identical to one that is kept, giving 81: 36 from Photoshop, 33 from Instagram and 12 from Luminar Neo.

| Kept                  | Dropped as near-identical |
| --------------------- | ------------------------- |
| Soft Warming          | Rise                      |
| Candlelight           | Kelvin                    |
| Crisp Winter          | Hudson                    |
| Kodak 5218 Kodak 2383 | Kodak 5218 Kodak 2395     |
| Fuji F125 Kodak 2393  | Fuji F125 Kodak 2395      |
| Gingham               | Reyes                     |
| Slumber               | Crema                     |
| Valencia              | Mayfair                   |
| Brannan               | Sutro                     |

The descriptions were cross-checked against published sources on 2026-12-19; neither Adobe nor Instagram describes its looks, and no LUT could be measured because Photoshop is not installed. Each description ends with how far it was checked. Instagram: all 33 are described by at least two sources (blog guides from 2016 to 2018, and two CSS recreations made by eye, [CSSgram](https://github.com/una/CSSgram) and [instagram.css](https://github.com/picturepan2/instagram.css), which are not Instagram's own settings); the sources disagree on one detail of Amaro, Walden, Moon and Inkwell. Photoshop: 2 are described by two sources that agree, 13 by one source, and 21 by none, so those 21 keep a description written from memory. A LUT holds only colour, so the vignette, texture, frame or blur that some of the Instagram filters add is not part of the look described here.

## Shipping the Q-DDL LUTs

- [x] Ship the Q-DDL LUTs with Lemonify as standard LUTs, on the website and the CLI, skipping the 14 duplicates and crediting Q-DDL (CC BY 4.0) (decision 3, how the set reaches a User's library).

## The list of 81

Each LUT is ticked when it is built. The source in brackets is the application the look comes from.

### 1. Film emulation (7)

- [ ] **Fuji Eterna 250D Fuji 3510** (Photoshop): low-contrast negative on a Fuji print: soft, muted colour with slightly cool green shadows and neutral highlights. Not confirmed: no source describes it.
- [ ] **Fuji Eterna 250D Kodak 2395** (Photoshop): the same negative on a Kodak print: more contrast and saturation, warmer highlights. Not confirmed: no source describes it.
- [ ] **Fuji F125 Kodak 2393** (Photoshop): fine-grain daylight negative on a Kodak print: strong contrast, rich colour, deep blacks. Not confirmed: no source describes it.
- [ ] **Fuji Reala 500D Kodak 2393** (Photoshop): neutral colour and natural skin, moderate contrast, slightly cyan shadows. Not confirmed: no source describes it.
- [ ] **Kodak 5205 Fuji 3510** (Photoshop): daylight Kodak negative on a Fuji print: warm mid-tones, cool green shadows, moderate contrast. Not confirmed: no source describes it.
- [ ] **Kodak 5218 Kodak 2383** (Photoshop): the classic cinema print look: warm highlights, deep cool shadows, strong contrast. Not confirmed: no source describes it.
- [ ] **Filmstock 50** (Photoshop): fine-grain daylight stock: a gentle contrast lift, slightly warm and saturated. Not confirmed: no source describes it.

### 2. Cinematic (2)

- [ ] **Teal Orange Plus Contrast** (Photoshop): shadows pushed to teal, skin and highlights to orange, with added contrast. Not confirmed: no source describes it.
- [ ] **Bleach Bypass** (Photoshop): high contrast, much lower saturation, crushed blacks and silvery highlights. Not confirmed: no source describes it.

### 3. Bright, punchy (6)

- [ ] **Clarendon** (Instagram): more contrast and saturation so colours pop, with a slight cool blue in the highlights. Checked: sources agree.
- [ ] **Lark** (Instagram): brighter, especially the light tones, with blues and greens boosted and reds muted. Checked: sources agree.
- [ ] **Juno** (Instagram): reds, oranges and yellows boosted, greens richer, blues cooler and skin warmer. Checked: sources agree.
- [ ] **Ludwig** (Instagram): bolder colours and stronger highlights, with the warmest colours pushed and little change in contrast. Checked: sources agree.
- [ ] **Lo-Fi** (Instagram): high contrast, deep shadows, stronger saturation and slightly warmer. Checked: sources agree.
- [ ] **Skyline** (Instagram): brighter with more pop, and warm colours warmer. Checked: sources agree.

### 4. Warm (11)

- [ ] **Candlelight** (Photoshop): a warm yellow-amber cast, like lamplight. Checked: one source only.
- [ ] **Soft Warming** (Photoshop): a gentle warm tint, slightly lifted, low contrast. Not confirmed: no source describes it.
- [ ] **Crisp Warm** (Photoshop): warmer colours with higher contrast. Checked: one source only.
- [ ] **Edgy Amber** (Photoshop): a warm yellow-amber cast. Checked: one source only.
- [ ] **Late Sunset** (Photoshop): orange and magenta split toning. Checked: one source only.
- [ ] **Fall Colors** (Photoshop): colours shifted to a warmer range. Checked: one source only.
- [ ] **Valencia** (Instagram): slightly brighter, faded and warm yellow, for a vintage look. Checked: sources agree.
- [ ] **Hefe** (Instagram): a warm golden cast with more contrast and saturation (the original also adds a slight vignette). Checked: sources agree.
- [ ] **Ginza** (Instagram): brighter, with a faint warm yellow glow. Checked: sources agree.
- [ ] **Helena** (Instagram): warm colours gently warmed, with an orange and teal feel. Checked: sources agree.
- [ ] **Ashby** (Instagram): brighter with a golden cast, vintage and slightly flat, with shadows not deepened. Checked: sources agree.

### 5. Cool (4)

- [ ] **Crisp Winter** (Photoshop): bright, with a cool blue tone and contrast as high as Crisp Warm. Checked: sources agree.
- [ ] **Amaro** (Instagram): brighter, with an aged feel (the original brightens the centre). Checked: sources disagree on whether shadows get stronger.
- [ ] **Walden** (Instagram): brighter and washed (the original brightens from the centre out). Checked: sources disagree on whether the tint is yellow or blue.
- [ ] **Brooklyn** (Instagram): brighter, with a white, milky cast and slightly less contrast. Checked: sources agree.

### 6. Dark, moody (6)

- [ ] **Foggy Night** (Photoshop): a blue night tone. Checked: one source only.
- [ ] **Moonlight** (Photoshop): a blue night tone. Checked: one source only.
- [ ] **Night From Day** (Photoshop): much darker, with a strong, saturated blue tint, turning daylight into night. Checked: sources agree.
- [ ] **Horror Blue** (Photoshop): dark, with a heavy cold blue cast and crushed shadows. Not confirmed: no source describes it.
- [ ] **Tension Green** (Photoshop): dark, with a green cast in shadows and mid-tones and muted colour. Not confirmed: no source describes it.
- [ ] **Futuristic Bleak** (Photoshop): lower colour vibrancy, with whites slightly darkened. Checked: one source only.

### 7. Faded, vintage (11)

- [ ] **Gingham** (Instagram): washed out, soft and flat, with a vintage feel and a yellowish tint in darker pictures. Checked: sources agree.
- [ ] **Slumber** (Instagram): less saturated, with a yellow, hazy, dreamy cast. Checked: sources agree.
- [ ] **Aden** (Instagram): low contrast, less saturated pastel, warmer, with a soft pink hue. Checked: sources agree.
- [ ] **Perpetua** (Instagram): light blues, greens and yellows lifted, graded from blue to yellow. Checked: sources agree.
- [ ] **Sierra** (Instagram): faded and soft (the original brightens the centre and adds a slight vignette). Checked: sources agree.
- [ ] **Stinson** (Instagram): subtle: slightly brighter and slightly washed out and dull. Checked: sources agree.
- [ ] **Vesper** (Instagram): brighter, with a yellow tint and smoother-looking skin. Checked: sources agree.
- [ ] **Dogpatch** (Instagram): high contrast with strong shadows, and the light colours washed out. Checked: sources agree.
- [ ] **Maven** (Instagram): darker, with stronger shadows and a slight yellow cast. Checked: sources agree.
- [ ] **Smokey** (Photoshop): muted and desaturated, with a grey haze. Not confirmed: no source describes it.
- [ ] **Drop Blues** (Photoshop): blues darkened and desaturated. Not confirmed: no source describes it.

### 8. Retro, cross-processed (9)

- [ ] **Nashville** (Instagram): brighter, with softer shadows, warm with a pink tint, nostalgic. Checked: sources agree.
- [ ] **1977** (Instagram): faded and brighter, with a red, rosy tint. Checked: sources agree.
- [ ] **X-Pro II** (Instagram): saturated, warm and high contrast (the original adds a strong vignette). Checked: sources agree.
- [ ] **Earlybird** (Instagram): a warm sepia tone, slightly faded and less saturated (the original adds a vignette). Checked: sources agree.
- [ ] **Toaster** (Instagram): high contrast with a burnt orange-red tone (the original darkens the edges with a vignette). Checked: sources agree.
- [ ] **Brannan** (Instagram): high contrast and brighter, metallic, with a yellow-tan tint. Checked: sources agree.
- [ ] **Charmes** (Instagram): high contrast, with colours warmed by a red tint. Checked: sources agree.
- [ ] **2-Strip** (Photoshop): the colour of two-strip Technicolor films of the 1920s to 1950s. Checked: one source only.
- [ ] **3-Strip** (Photoshop): the colour of three-strip Technicolor films of the 1920s to 1950s. Checked: one source only.

### 9. Portrait toning (7)

- [ ] **Athena** (Luminar Neo): look not documented; needs a reference from Luminar Neo.
- [ ] **Gloria** (Luminar Neo): look not documented; needs a reference from Luminar Neo.
- [ ] **Maria** (Luminar Neo): look not documented; needs a reference from Luminar Neo.
- [ ] **Rosa** (Luminar Neo): look not documented; needs a reference from Luminar Neo.
- [ ] **Sina** (Luminar Neo): look not documented; needs a reference from Luminar Neo.
- [ ] **Venus** (Luminar Neo): look not documented; needs a reference from Luminar Neo.
- [ ] **Palm Springs** (Luminar Neo): look not documented; needs a reference from Luminar Neo.

### 10. Black and white (3)

- [ ] **Moon** (Instagram): black and white, brighter. Checked: sources disagree on how much contrast it adds.
- [ ] **Willow** (Instagram): washed-out black and white with a hint of sepia or purple, darker than Moon (the original adds a slight vignette). Checked: sources agree.
- [ ] **Inkwell** (Instagram): plain black and white. Checked: sources disagree on whether contrast goes up or down.

### 11. Abstract, duotone (10)

- [ ] **Blacklight Poster** (Photoshop): extreme saturation with shifted hues, glowing like a poster under ultraviolet light. Not confirmed: no source describes it.
- [ ] **Cobalt-Carmine** (Photoshop): a two-tone map between cobalt blue and carmine. Not confirmed: no source describes it.
- [ ] **Gold-Blue** (Photoshop): a two-tone map between gold and blue. Not confirmed: no source describes it.
- [ ] **Gold-Crimson** (Photoshop): a two-tone map between gold and crimson. Not confirmed: no source describes it.
- [ ] **Green-Red** (Photoshop): a two-tone map between green and red. Not confirmed: no source describes it.
- [ ] **Pastel 8 Hues** (Photoshop): a very strong colour effect. Checked: one source only.
- [ ] **Sienna-Blue** (Photoshop): a two-tone map between sienna and blue. Not confirmed: no source describes it.
- [ ] **Turquoise-Sepia** (Photoshop): a two-tone map between turquoise and sepia. Not confirmed: no source describes it.
- [ ] **Red Blue Yellow** (Photoshop): colours remapped to red, blue and yellow for a retro look. Checked: one source only.
- [ ] **Teal Magenta Gold** (Photoshop): colours remapped to teal, magenta and gold for a retro look. Checked: one source only.

### 12. Look not known (5)

- [ ] **1960** (Luminar Neo): look not documented; needs a reference from Luminar Neo.
- [ ] **1990** (Luminar Neo): look not documented; needs a reference from Luminar Neo.
- [ ] **Beijing** (Luminar Neo): look not documented; needs a reference from Luminar Neo.
- [ ] **Manhattan** (Luminar Neo): look not documented; needs a reference from Luminar Neo.
- [ ] **Wooden** (Luminar Neo): look not documented; needs a reference from Luminar Neo.
