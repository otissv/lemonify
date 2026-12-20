# Standard LUTs

The LUTs that ship with Lemonify. `catalogue.json` lists them: the sources they come from, the categories and subcategories they are filed under, and for each LUT its name, description, file and what the file holds. Each file is the LUT as Lemonify stores it, gzipped. After every database migration run the app brings its standard LUTs up to the catalogue, so a change here needs no migration. A LUT taken out of the catalogue is removed from the database unless a document or workflow uses it. One that is kept that way has no shipped file any more, so it works only where its unpacked copy is already in the data folder: do not remove a LUT that may be in use.

## Adding LUTs

Add the source to `sources` in the catalogue first (name, description, author, licence, licence address, source address and, if the licence asks, what was changed), then run:

```sh
node --experimental-transform-types --import ./scripts/images/register-alias.ts scripts/luts/add-standard-lut.ts --source <id> --category <id> <file.cube>…
```

A new category also takes `--category-label`. The subcategory, name and description are worked out from the LUT's colours unless `--subcategory`, `--name` or `--description` give them. Worked out names are numbered in turn through the categories, so adding a LUT to one category moves up the numbers of the same name in the categories after it; ids never change.

## Q-DDL

The LUTs in `q-ddl/` are the free colour LUTs published by Q-DDL, licensed under the [Creative Commons Attribution 4.0 International License](https://creativecommons.org/licenses/by/4.0/). Its site is gone; the [Internet Archive keeps a copy](https://web.archive.org/web/2024/https://quickddl.net/free_color_luts/index.html).

They are changed from the originals: each value was rounded to a 16-bit step, the 14 LUTs whose colours repeat another one are left out, and each is renamed and described by what it does to colour. The ids keep the original names (`standard-avila` was published as Avila).
