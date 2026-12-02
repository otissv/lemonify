/**
 * Strokes are drawn in groups of this many, the painting after each group
 * kept as a checkpoint (decision 16 of the painting to-do): on the server as
 * a file, in the browser engines as the picture the group drew, which the
 * render cache keeps by a key naming everything painted up to it.
 */
export const CHECKPOINT_EVERY = 16
