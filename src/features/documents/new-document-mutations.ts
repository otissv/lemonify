import { mutationOptions } from '@tanstack/react-query'
import type { QueryClient } from '@tanstack/react-query'

import { summaryOf } from '@/features/documents/document'
import type { DocumentView } from '@/features/documents/document'
import {
  createDocument,
  createDocumentFromWorkflow,
  createDocumentsFromImages,
  importDocument,
} from '@/features/documents/documents-client'
import { documentLists } from '@/features/documents/documents-queries'
import type { ImageSelection } from '@/features/sources/image-requests'
import { usageChanged } from '@/features/sources/images-queries'
import { usePipelineStore } from '@/store/pipeline-store'

/** Makes a document, which goes in the lists and in the editor from the server's answer, so neither asks for it. Someone waits for it, so without a network it fails at once. */
function madeBy<TAsk>(
  client: QueryClient,
  make: (ask: TAsk) => Promise<DocumentView>,
) {
  return mutationOptions({
    networkMode: 'always',
    mutationFn: (ask: TAsk) => make(ask),
    onSuccess: (made) => {
      documentLists.add(client, summaryOf(made))
      usePipelineStore.getState().confirmDocument(made, false)
    },
  })
}

/** Makes a document on an image, or with nothing in it. */
export function createDocumentOptions(client: QueryClient) {
  return madeBy(client, (ask: Parameters<typeof createDocument>[0]) =>
    createDocument(ask),
  )
}

/** Makes a document from a document file. */
export function importDocumentOptions(client: QueryClient) {
  return madeBy(client, (file: Blob) => importDocument(file))
}

/** Makes a document from a workflow. */
export function documentFromWorkflowOptions(client: QueryClient) {
  return madeBy(
    client,
    (ask: Parameters<typeof createDocumentFromWorkflow>[0]) =>
      createDocumentFromWorkflow(ask),
  )
}

/** Makes a document of each of the images. */
export function documentsFromImagesOptions(client: QueryClient) {
  return mutationOptions({
    networkMode: 'always',
    mutationFn: (images: ImageSelection) => createDocumentsFromImages(images),
    onSuccess: (made) => {
      for (const document of made) documentLists.add(client, document)
      void usageChanged(client)
    },
  })
}
