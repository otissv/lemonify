const MEGABYTE = 1024 * 1024

/**
 * The most texture memory the engine's texture pool holds before it frees
 * the least recently used pictures (decision 17). One 2560 × 2560 picture
 * takes about 26 MB, so this holds about 19. Lower it if weaker GPUs lose
 * their device under it.
 */
export const TEXTURE_MEMORY_LIMIT_BYTES = 512 * MEGABYTE

/** Every texture is 8-bit RGBA, as Sharp works for most operations. */
export const BYTES_PER_PIXEL = 4

/** How many times one engine may lose its device before the editor moves on to the next engine. */
export const ENGINE_LOSS_LIMIT = 3
