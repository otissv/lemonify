import { FrameImage } from '@/features/documents/frame-image'
import { PictureSourceKind } from '@/features/documents/picture-source'
import type { PictureSource } from '@/features/documents/picture-source'

interface PictureImageProps {
  picture: PictureSource
  /** What the picture is, for assistive technology. */
  name: string
  className?: string
  /** Called once an image has loaded; a frame is drawn at once. */
  onLoad?: () => void
}

/** A picture from either source: an image the browser loads, or a frame the browser engine drew. */
export function PictureImage({
  picture,
  name,
  className,
  onLoad,
}: PictureImageProps): React.JSX.Element {
  if (picture.kind === PictureSourceKind.Frame) {
    return (
      <FrameImage
        of={picture.of}
        shown={picture.shown}
        name={name}
        className={className}
      />
    )
  }
  return (
    <img
      src={picture.url}
      alt={name}
      draggable={false}
      data-slot="picture"
      className={className}
      onLoad={onLoad}
    />
  )
}
