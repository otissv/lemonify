import path from 'node:path'

import { CloudSourceStore } from '../storage/cloud-source-store.ts'
import { LocalCopies } from '../storage/local-copies.ts'
import { UploadStaging } from '../storage/upload-staging.ts'
import { MemoryObjectStorage } from './memory-object-storage.ts'

/** The app's own store on a bucket in memory, with its copies in `folder`, where a test can write a file by its hash and read one back. */
export function testSourceStore(folder: string): CloudSourceStore {
  const kind = path.basename(folder)
  const copies = new LocalCopies({
    objects: new MemoryObjectStorage(),
    directory: path.dirname(folder),
    kinds: [kind],
    maxBytes: Number.MAX_SAFE_INTEGER,
  })
  return new CloudSourceStore(copies, kind, new UploadStaging(folder))
}
