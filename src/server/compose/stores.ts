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
import { R2ObjectStorage } from '../storage/r2-object-storage.ts'
import { UploadStaging } from '../storage/upload-staging.ts'
import { FileRenderStore } from '../tools/render-store.ts'
import type { RenderStore } from '../tools/render-store.ts'
import type { ResultStore } from '../tools/result-store.ts'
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
  /** Lets go of the connections to the bucket. */
  close(): void
}

/** Every file is kept in the R2 bucket; the folders in the data folder hold only this server's copies, which can be deleted at any time. */
export function buildStores(config: Config): Stores {
  const objects = new R2ObjectStorage(config.r2)
  const folders = {
    sources: sourcesDir(config),
    luts: lutsDir(config),
    results: resultsDir(config),
  }
  const kinds = {
    sources: path.basename(folders.sources),
    luts: path.basename(folders.luts),
    results: path.basename(folders.results),
  }
  const copies = new LocalCopies({
    objects,
    directory: config.dataDir,
    kinds: Object.values(kinds),
    maxBytes: config.fileCacheBytes,
  })
  const luts = new CloudSourceStore(
    copies,
    kinds.luts,
    new UploadStaging(folders.luts),
  )
  return {
    sources: new CloudSourceStore(
      copies,
      kinds.sources,
      new UploadStaging(folders.sources),
    ),
    luts: new StandardLutStore(
      luts,
      path.resolve(STANDARD_LUTS_ROOT),
      new Map(
        STANDARD_CATALOGUE.luts.map((lut) => [lut.contentHash, lut.file]),
      ),
      folders.luts,
    ),
    results: new CloudResultStore(copies),
    renders: new CloudRenderStore(
      objects,
      new FileRenderStore(renderCacheDir(config), config.renderCacheBytes),
    ),
    close: () => objects.close(),
  }
}
