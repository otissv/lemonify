# Standard LUTs

The LUTs in this folder are the free colour LUTs published by [Q-DDL](https://quickddl.net/free_color_luts/index.html), licensed under the [Creative Commons Attribution 4.0 International License](https://creativecommons.org/licenses/by/4.0/).

They are changed from the originals: each value is converted from the published `.cube` text to a 16-bit whole number and compressed, and the 14 LUTs whose colours repeat another one are left out. `scripts/luts/build-standard-luts.ts` builds this folder and `migrations/standard-luts.json` from the downloaded packs.
