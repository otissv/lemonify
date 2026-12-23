import type { BucketArea } from '@/features/painting/area-runs'
import type { BucketStroke } from '@/features/painting/stroke'

import type { PaintBucketService } from '../services/paint-bucket-service.ts'
import type { LayerContext } from './handler-context.ts'

type PaintBucket = Pick<PaintBucketService, keyof PaintBucketService>

export class PaintBucketHandler {
  readonly #bucket: PaintBucket

  constructor(bucket: PaintBucket) {
    this.#bucket = bucket
  }

  stroke({ actor, params, body }: LayerContext): Promise<BucketStroke> {
    return this.#bucket.stroke(actor, params.id, params.layerId, body)
  }

  wandArea({ actor, params, body }: LayerContext): Promise<BucketArea> {
    return this.#bucket.selectArea(actor, params.id, params.layerId, body)
  }
}
