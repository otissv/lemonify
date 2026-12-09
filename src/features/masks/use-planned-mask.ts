import { useEffect, useMemo, useState } from 'react'

import { maskImagesOf } from '@/features/documents/mask-image-loader'
import { enginePictures } from '@/features/documents/picture-loader'
import { useBrowserPlanned } from '@/features/documents/use-browser-plan'
import type { MaskTarget } from '@/features/layer-tools/layer-target'
import type { MaskPixels } from '@/features/masks/mask-image'
import { withLiveStrokes } from '@/features/pipeline/plan/live-stroke'
import { plannedMaskOf } from '@/features/pipeline/plan/planned-mask'
import type { PlannedMask } from '@/features/pipeline/plan/planned-mask'
import { useBrowserPictureStore } from '@/store/browser-picture-store'

/** The mask being edited as the browser plan draws it, with the strokes being painted on it; undefined in Quick Mask and when the browser does not draw it. */
export function usePlannedMask(
  documentId: string,
  target: MaskTarget,
): PlannedMask | undefined {
  const plan = useBrowserPlanned(documentId)?.plan
  const live = useBrowserPictureStore((state) => state.liveStrokes[documentId])
  const stepId = target.step.id
  const onMask = target.of !== 'selection'
  return useMemo(() => {
    if (!onMask || plan === undefined) return undefined
    const drawn =
      live === undefined ? plan : (withLiveStrokes(plan, live) ?? plan)
    return plannedMaskOf(drawn, stepId)
  }, [onMask, plan, live, stepId])
}

/** The library images a planned mask reads, decoded in the browser; undefined until they all are, or when one cannot be read. */
export function usePlannedMaskImages(
  planned: PlannedMask | undefined,
): ReadonlyMap<string, MaskPixels> | undefined {
  const pathsKey = JSON.stringify(
    planned === undefined ? null : Object.values(planned.images).sort(),
  )
  const [read, setRead] = useState<{
    key: string
    images: ReadonlyMap<string, MaskPixels>
  }>()
  useEffect(() => {
    const paths: string[] | null = JSON.parse(pathsKey)
    if (paths === null) return
    const controller = new AbortController()
    const loader = maskImagesOf(enginePictures)
    void Promise.all(
      paths.map(
        async (path) =>
          [path, await loader.pixels(path, controller.signal)] as const,
      ),
    )
      .then((pairs) => {
        if (!controller.signal.aborted)
          setRead({ key: pathsKey, images: new Map(pairs) })
      })
      .catch(() => {
        if (!controller.signal.aborted) setRead(undefined)
      })
    return () => {
      controller.abort()
    }
  }, [pathsKey])
  if (planned === undefined) return undefined
  if (Object.keys(planned.images).length === 0) return NO_IMAGES
  return read?.key === pathsKey ? read.images : undefined
}

const NO_IMAGES: ReadonlyMap<string, MaskPixels> = new Map()
