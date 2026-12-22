import path from 'node:path'

import {
  lutsDir,
  renderCacheDir,
  resultsDir,
  sourcesDir,
} from '../config/config.ts'
import type { Config } from '../config/config.ts'
import { CloudRenderStore } from '../storage/cloud-render-store.ts'
import { CloudResultStore } from '../storage/cloud-result-store.ts'
import { CloudSourceStore } from '../storage/cloud-source-store.ts'
import { LocalCopies } from '../storage/local-copies.ts'
import type { ObjectStorage } from '../storage/object-storage.ts'
import { R2ObjectStorage } from '../storage/r2-object-storage.ts'
import { FileRenderStore } from '../tools/render-store.ts'
import type { RenderStore } from '../tools/render-store.ts'
import { FileResultStore } from '../tools/result-store.ts'
import type { ResultStore } from '../tools/result-store.ts'
import { FileSourceStore } from '../tools/source-store.ts'
import type { SourceStore } from '../tools/source-store.ts'
import { STANDARD_CATALOGUE } from '../tools/standard-catalogue.ts'
import {
  STANDARD_LUTS_ROOT,
  StandardLutStore,
} from '../tools/standard-lut-store.ts'

export type Stores = {
  sources: SourceStore
  luts: SourceStore
  results: ResultStore
  renders: RenderStore
}

type OwnFiles = Omit<Stores, 'renders'>

function filesOnDisk(config: Config): OwnFiles {
  return {
    sources: new FileSourceStore(sourcesDir(config)),
    luts: new FileSourceStore(lutsDir(config)),
    results: new FileResultStore(resultsDir(config)),
  }
}

function filesInCloud(config: Config, objects: ObjectStorage): OwnFiles {
  const kinds = {
    sources: path.basename(sourcesDir(config)),
    luts: path.basename(lutsDir(config)),
    results: path.basename(resultsDir(config)),
  }
  const copies = new LocalCopies({
    objects,
    directory: config.dataDir,
    kinds: Object.values(kinds),
    maxBytes: config.fileCacheBytes,
  })
  return {
    sources: new CloudSourceStore(
      copies,
      kinds.sources,
      new FileSourceStore(sourcesDir(config)),
    ),
    luts: new CloudSourceStore(
      copies,
      kinds.luts,
      new FileSourceStore(lutsDir(config)),
    ),
    results: new CloudResultStore(copies),
  }
}

/** Where files are kept: in R2 when it is configured, with this server's copies in the data folder, or in the data folder alone. */
export function buildStores(
  config: Config,
  objects: ObjectStorage | null = config.r2 === null
    ? null
    : new R2ObjectStorage(config.r2),
): Stores {
  const files =
    objects === null ? filesOnDisk(config) : filesInCloud(config, objects)
  const renders = new FileRenderStore(
    renderCacheDir(config),
    config.renderCacheBytes,
  )
  return {
    ...files,
    luts: new StandardLutStore(
      files.luts,
      path.resolve(STANDARD_LUTS_ROOT),
      new Map(
        STANDARD_CATALOGUE.luts.map((lut) => [lut.contentHash, lut.file]),
      ),
      lutsDir(config),
    ),
    renders:
      objects === null ? renders : new CloudRenderStore(objects, renders),
  }
}
