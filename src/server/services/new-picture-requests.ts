import type { Actor } from '../domain/actor.ts'

/** What the library calls when a picture is added, to have the models work it out in the background (AI tools decisions 80 and 88). */
export interface NewPictureRequests {
  /** Queues the picture. Never fails what added it: a picture that cannot be queued is logged and worked out with the rest of the library later. */
  request(actor: Actor, sourceId: string): Promise<void>
}
